# 03a priority simulation — BEFORE numbers for "Smart kitchen priority" (STEP 1, report only)

Lane `lane-05/engine-priority`, base `origin/module-02b-tk` @ 7b6a2586 (03a v1.2.20: promise cap FB-1, pull-back on Done FB-2, early fill per free slot EF-1, `isQueued`). **No engine change.** This report documents what today's engine does; the tests that produce every number are `packages/engine/test/priority-before.test.ts` (driver: `priority-before-kit.ts`), marked as documenting current behaviour.

Reproduce the tables: `PRIORITY_SIM_OUT=/some/file.md pnpm vitest run packages/engine/test/priority-before.test.ts` (each scenario appends its full order table). The tests assert the summaries and the fire / done times quoted below, so a change in engine behaviour fails them.

## 1. Method

**Driver** (deterministic clock, the real engine, the hub's order of operations as in `test/sim/run.ts`):

- *Submit*: `planOrder` at `now`, then the §4.2 batch folded at `now` (priority-kit `submit`).
- *Pass*: `getTickIntents` whenever `now ≥ nextDueAt(state, now)`; its drafts folded at `now`. After a submit the pass runs again at the same instant (the hub's next 500 ms tick, taken at 0 ms).
- *Start*: tapped at the pass that fired the line (`two_tap`, the product default). *Done*: at Start + prep + cook, or the scenario's own time (a dish done early / an overrun). `ItemServed` when the order's last line is done.
- The driver stops at every event and every `nextDueAt` instant, so `isQueued` is read at every instant it can change.

**Kitchen settings** are the product defaults (01a / 03a §4.5 A-12): Waada Guard, `freeze_ms` 2 min, `min_slack_keep_ms` (keep) 1 min, promise padding 3 min for every order type, weights dine-in 100 / takeaway 200 / follow-up 300, `max_early_ms` 1 min, no `max_delay_ms` (no priority), carry 0. Tandoor: batch, `freshness_window_ms` 2 min.

**Measures** (minutes from t0, one decimal):

| Measure | Definition |
|---|---|
| T | the group's kitchen target at submit (latest group of the order) |
| P | the promise shown (`EngineOrder.promise_ms` = T + padding) |
| Ready | the order's last Done |
| Late / promise broken | `max(0, Ready − P)`; broken when > 0 |
| Quote | `P − placed`: how long the customer was told to wait |
| Idle slot-minutes | free units × time on the studied stations, first order → last Done (15 s samples; a batch station counts as one unit, a load holds it whole) |
| … while a line waited | idle units while a line for that station was placed and not fired (min(free, waiting)): the capacity the owner's backfilling could use |
| … while a queued line waited | the same, counting only lines `isQueued` at that instant: idle that is waste even by today's own EF-1 definition |
| Food wait | Σ over each sync group's lines of (group ready − line done): minutes a finished dish waits for its partner |

## 2. Results — the BEFORE numbers

### Summary

| Scenario | Orders | Broken | Avg / worst late | Avg / worst quote | Idle (studied) | Idle while a line waited | … a queued line | Food wait |
|---|---|---|---|---|---|---|---|---|
| 1 · 1 Karahi slot, B at +2 | 2 | 0 | 0 / 0 | 51.5 / 60 | 19 | 19 | 17 | 1 |
| 1 · B at +10 | 2 | 0 | 0 / 0 | 47.5 / 52 | 19 | 19 | 9 | 1 |
| 1 · B at +15 | 2 | 0 | 0 / 0 | 45 / 47 | 19 | 19 | 4 | 1 |
| 1 · B at +17 | 2 | 0 | 0 / 0 | 44 / 45 | 19 | 19 | 2 | 1 |
| 1 · B at +19 | 2 | 0 | 0 / 0 | 43 / 43 | 19 | 19 | 0 | 1 |
| 2 · 2 Karahi slots (one busy to +20), B at +2 | 2 | 0 | 0 / 0 | 42 / 43 | 20 | 19 | 17 | 1 |
| 2 · B at +10 | 2 | 0 | 0 / 0 | 38 / 43 | 20 | 19 | 9 | 1 |
| 2 · B at +15 | 2 | 0 | 0 / 0 | 35.5 / 43 | 20 | 19 | 4 | 1 |
| 2 · B at +17 | 2 | 0 | 0 / 0 | 34.5 / 43 | 20 | 19 | 2 | 1 |
| 2 · B at +19 | 2 | 0 | 0 / 0 | 33.5 / 43 | 20 | 19 | 0 | 1 |
| 3a · Tandoor: dine-in round, then takeaway | 2 | 0 | 0 / 0 | 10.3 / 12.5 | 0 | 0 | 0 | 0 |
| 3b · takeaway, then dine-in round | 2 | 0 | 0 / 0 | 10.3 / 12.5 | 0 | 0 | 0 | 0 |
| 3c · 5 takeaways vs 1 dine-in (arrives 2nd) | 6 | 0 | 0 / 0 | 14.4 / 20 | 0 | 0 | 0 | 0 |
| 3d · 1 dine-in (first) vs 5 takeaways | 6 | 0 | 0 / 0 | 13.4 / 18.5 | 0 | 0 | 0 | 0 |
| 3e · dine-in karahi + naan vs 6 takeaways | 7 | 0 | 0 / 0 | 18.3 / 23 | 14 | 14 | 2 | 1 |
| 4a · slot frees on time (reference) | 3 | 0 | 0 / 0 | 42 / 61 | 0 | 0 | 0 | 9 |
| 4b · Karahi done 5 min early | 3 | 0 | 0 / 0 | 42 / 61 | 0 | 0 | 0 | 4 |
| **5a · Friday rush, overruns +3 min** | 36 | **0** | 0 / 0 | **42 / 81** | 612.3 | **200.5** | 23.3 | **202** |
| **5b · Friday rush, overruns +8 min** | 36 | **3** | **0.3 / 5** | 42 / 81 | 597.3 | 192 | 23.3 | **231** |

### Scenario 1 — one Karahi slot

A at t0: fish 40 (Fish station) + karahi 20, finish together. B: one karahi 20, arriving at +2, +10, +15, +17, +19. **Identical outcome for every arrival:**

| Line | Planned fire | Fired | Done | Order T / P / Ready |
|---|---|---|---|---|
| A fish | 0 | 0 | 40 | A: 40 / 43 / 40 |
| A karahi | 20 | **19** | **39** | |
| B karahi | 39 | 39 | 59 | B: 59 / 62 / 59 |

- The Karahi is idle 0 → 19 with B waiting. B is `isQueued` from its arrival, but EF-1's fit rule (A1: the whole cook from now must fit beside every planned booking) never lets a 20-min karahi start before A's booking, so it lands at 59 and is quoted 43–60 min for a 20-min dish.
- A's karahi fires at 19, not 20: pass 1 places an older line at `d − keep` (the 1-min Waada Guard cushion, D6), so it is done 1 min before its fish (food wait 1).
- What the owner's backfilling rule would allow (analysis, not run): B at +2 could cook 2 → 22 and push A's karahi to 22 → 42, 2 min past its fish and inside A's slack (P − planned ready = 3 min, plus the fish's hold time) — B ready ~22 instead of 59. At +10 / +15 / +17 the push (10 / 15 / 17 min) exceeds a 3-min slack unless the fish holds that long; at +19 there is nothing to gain.

### Scenario 2 — two Karahi slots, one busy (Z: karahi 30, started t0−10, done +20)

Same A and B. **Identical outcome for every arrival:** A karahi 19 → 39, **B fires 20 → 40** (T 40, P 43).

- The second slot is idle from t0 to 19 while B waits (17 / 9 / 4 / 2 / 0 min of it with B queued).
- The cause is the keep cushion alone: A's karahi booked from 19 (not its deadline 20) overlaps Z by one minute, so at 19–20 B would make three units on two slots. Placement (pass 1 runs before the new order, D6) and early fill (A1) both refuse. With A at its own deadline 20, B could start on arrival and be ready at 22 / 30 / 35 / 37 / 39, with nobody later.

### Scenario 3 — Tandoor batch (8 naan, 5 min)

| Case | Fire order | Notes |
|---|---|---|
| 3a dine-in 6 naan at 0, takeaway 4 at 0.5 | D 0, TA 5 | arrival order |
| 3b takeaway 4 at 0, dine-in 6 at 0.5 | TA 0, D 5 | arrival order — the takeaway weight (200) is not read on a batch station (BQ-2) |
| 3c TA1–TA5 (4 each) at 0,1,2,3,4; D (6) at 1.5 | TA1 0; TA2 **and TA3** 5; D 10; TA4, TA5 15 | TA3 (arrived 2) joins TA2's open load (4 + 4 = 8) and goes ahead of D (arrived 1.5; 6 naan do not fit beside 4). D is fired 8.5 min after arrival, ready 15 (P 18). |
| 3d D (6) at 0; TA1–TA5 at 0.5 … 4.5 | D 0; TA1, TA2 5; TA3, TA4 10; TA5 15 | |
| 3e D: karahi 20 + 6 naan (sync) at 0; TA1–TA6 at 12 … 17 | D naan 14 → 19; TA1, TA2 **19**; TA3, TA4 24; TA5, TA6 29 | the Tandoor is idle 0 → 14; TA1 (12) and TA2 (13) wait behind D's timed load |

- **Neither order type starves.** On a batch station the queue is arrival order (BQ-1) plus load packing; weights order nothing (BQ-2). A dine-in table can be overtaken by later takeaways that fit an open load (3c).
- 3e: backfilling would fire TA1 at 12 (ready 17 instead of 24) and push D's naan load to 17 → 22, 2 min after its karahi, inside D's 3-min slack.

### Scenario 4 — a slot frees early

One Karahi slot. X (karahi 20) at 0; S at +1 (fish 30 + karahi 20, finish together: *scheduled*); Q at +2 (karahi 20: *queued*).

| Line | Planned | 4a: X done on time (20) | 4b: X done 5 min early (15) |
|---|---|---|---|
| S fish | 10 | fired **1** (early fill) → 31 | fired **1** (early fill) → 31 |
| S karahi | 20 | 20 → 40 | **15 (early fill) → 35** |
| Q karahi | 40 | 40 → 60 | 35 (early fill) → 55 |
| Food wait (S) | | 9 | 4 |

- The freed slot goes to S's karahi: by 15 its fish is cooking and lands first, so S's karahi has become *queued* and is first in queue order (planned fire 20 before Q's 40). Q is pulled in 5 min by the chain.
- S's fish was fired 9 min early at t = 1: EF-1 asks whether a sync sibling "needs longer from t to land than this one would if fired now", and reads the karahi's land as if it could fire now (21), though the only Karahi slot is busy until 20. The fish is then done at 31 and waits 9 min (4 min in 4b).

### Scenario 5 — one simulated Friday rush

Seeded (2026), 36 orders placed between +2 and +93.5 (busier from +40 to +100), 60 % dine-in / 40 % takeaway, 1–2 mains (Karahi 18–25 min on 3 slots, Handi 15–18 on 2, BBQ 10–15 on 4) + a naan round (2–6 naan, 4 min, Tandoor batch 12) per order, all synced. Every 6th slot line is done 3 min early; every 8th overruns (+3 min in 5a, +8 min in 5b). 91 lines.

| | 5a (+3 min overruns) | 5b (+8 min overruns) |
|---|---|---|
| Promises broken | **0** | **3** (O04 2.5, O09 4, O26 5 min) |
| Average / worst lateness | 0 / 0 | 0.3 / 5 |
| Quote (P − placed), all / dine-in / takeaway | 42 / 39.9 / 45.8 avg; worst 81 | same |
| Quote, first 12 orders → last 12 orders | 26.6 → 53.3 | |
| Idle unit-minutes: BBQ / Handi / Karahi / Tandoor | 445 / 25.3 / 80.8 / 61.3 | 430 / 25.3 / 80.8 / 61.3 |
| … while a line for it waited | 130.8 / 8.5 / 0 / 61.3 (Σ 200.5) | Σ 192 |
| … while a queued line waited | 5 / 5 / 0 / 13.3 (Σ 23.3) | Σ 23.3 |
| Food wait, total / per order / orders > 5 min / worst | **202** / 5.6 / 11 / **38 (O21)** | 231 / 6.4 / 14 / 38 |
| Lines fired by early fill | 54 of 91 | 54 of 91 |

What drives the rush numbers:

- **Promises are kept by quoting long.** Every order is placed on time by construction (§3.5.3: "a full kitchen shows as a later promise"), so the only breaks come from overruns longer than the 3-min padding (5b). The cost is in the quote: it doubles through the rush, worst 81 min (O36, a Handi order). This is the number the feature can move; "promises broken" is already near zero.
- **Idle capacity beside waiting work**: the BBQ (4 slots) has 131 idle unit-minutes while a BBQ line was waiting — almost all *scheduled* lines held to finish with a slower Karahi / Handi partner (only 5 with a queued line). The Tandoor is idle 61 min with timed naan rounds waiting.
- **Food wait has three sources**, all visible in the table:
  1. *EF-1 fires a sync line whose partner cannot start*: O21's karahi fired at 69.5 (planned 103.5) because its Handi sibling "could" land sooner if fired now — but the Handi was full; it waited 33 min for its group. O13: 29 min, O31: 18 min, O35: 18.5 min (two BBQs of one group, one early-filled).
  2. *D36 serialisation* (F §4.7 "Intra-order collisions"): O06's two Handis collide with another order's booking, so the longer one is packed to end where its sibling starts — planned 21 → 38 for a group target of 54 (17 min food wait, planned at submit).
  3. *The keep cushion*: an older sync line placed by pass 1 at `d − keep` is ready 1 min before its partners (scenarios 1, 2, 3e).

## 3. What already exists that expresses the model's variables

| Model variable | Exists today as | Where | Matches? |
|---|---|---|---|
| SCHEDULED vs QUEUED | `isQueued(state, line, t)`: queued = late only because of its station's queue; scheduled = held round, awaiting / unplaced order, pickup hold, or a sync sibling that needs longer from t | `packages/engine/src/queued.ts`; 03a v1.2.20 EF-1 | Close. Differs in the sibling test (below, D-3). |
| Queued lines fire as soon as a slot frees | EF-1 early fill: a queued line is a candidate at any now, after the lines eligible by `d − max_early_ms`, in queue order (`fire_ms`, id), one per free unit; batch: the first waiting load whose members are all queued, when the station is free | `tick.ts` `fillCandidates`, `fillOrder`, `fillStation`, `fillLoad`, `softCandidates` | Yes, but only if the whole cook fits before every other booking (A1) — no backfilling (D-1). |
| Pull scheduled lines back when a slot frees | FB-2: Done / served re-runs pass 1 on the station; fires only move earlier | `plan.ts` `replanFreed` | Partly: moves the station's own bookings; never moves the group's T or its siblings on other stations. |
| The promise is everyone's cap | FB-1: an overrun cascade or late-Start shift never moves a fire past `P − carry − cook − prep` | `tick.ts` `fireBound`, `pushDown`; `view.ts` `lateStartShift` | Only for shifts. Placement works to T, not P (D-2). |
| Slack to promise | Implicit: `P − T` = the padding (`promise_padding_<type>_ms`, station `promise_padding_ms`; 3 min default), "never consumed by other orders" (D6) | §3.5.1 step 5, §3.5.3 | Opposite intent (D-2). |
| Keep margin | `min_slack_keep_ms` (1 min): pass 1 places an older line at `d − keep`; "the last keep of an older line is never given to a newer order" (D6); auto-fill urgency = planned slack ≤ keep | `replan.ts` `stationPolicy` (l. 61–66), `pass1Order` (l. 202); `tick.ts` `fillOrder` | A fixed cushion owned by the older line, not a budget a newer line may spend. Costs B 18 min in scenario 2. |
| Freeze | `freeze_ms` (2 min): a line within 2 min of its fire is fixed input to every re-plan; only boost and capacity changes move it (D15) | §3.5.3, `replan.ts` | A backfill would have to respect or override it. |
| Priority when slack nears zero | STAB-7 max delay: `ItemAdded.max_delay_ms` (1–30 min per item / branch default; null = "No limit", 30 min). A group whose projected land passes `T + max_delay` becomes priority (`LinePrioritized`): its lines go first in pass 1, auto-fill and batch pull-ins, in lateness-onset order | §3.5.7 PR-1…PR-9; `slip.ts` (`priorityDueOf`, `MAX_DELAY_NO_LIMIT_MS`), `priority.ts` | Reactive (after a group is already late against T), measured from T not P, off by default (no `max_delay_ms` in these runs). |
| Order-type weight | `weight_dine_in_pct` / `takeaway` / `delivery` / `parking` / `follow_up` (100 / 200 / 200 / 200 / 300) × item `weight_pct`. Read in pass 1 ties (`w × waiting`), auto-fill among non-urgent lines, and §3.5.6 overload (`d + Λ·100/w`: a weight-2 line carries half the lateness) | §3.5.2, §3.5.6; `replan.ts` `weightOf` (l. 85) | Branch-wide, not per station; ignored on batch stations (BQ-2), on EDF, and in EF-1's queued-only order; in overload it does move lateness onto the lower weight (bounded only by `max_late_ms`). |
| Hold time of a dish / partner | none. Nearest: `max_early_ms` (item, default 1 min: how early a sync line may be ready before T, a placement window), batch `freshness_window_ms` (2 min: join window, capped by `max_early_ms`), `max_late_ms` (overload cap) | §3.5.3, §3.6.1 item 1, `batch.ts` `freshnessOf` | No per-dish hold field exists anywhere (events, domain, engine). |
| Partner already cooking | indirect: `isQueued` reads a cooking sibling's live end; nothing ranks by it | `queued.ts` `earliestLand` | Not a priority term. |
| Manual Start now / boost, recorded | `OrderBoosted` (permission `boost-order`; earliest fit, others re-placed, frozen ones too; marks `boost` / `moved`); Give me more (`pullEarly`, `FireDispatched { reason: 'pulled' }`); the Pass's "Start now?" (03b KQ18-4 `startEarly`, `reason: 'pulled'` + `ItemStarted`); expedite (`ItemsReleased.expedite`, follow-up weight) | §3.9; `view.ts` `pullEarly`; `apps/hub/src/kds/commands/start-done.ts` | Yes — every override is an event. |
| Per-branch switch | none; `policy` is per station (`waada_guard` / `edf` / `fifo`) | 01a station config, `EngineConfigApplied` | A new setting (01a / 01c / 03a) when the feature is specified. |

## 4. Where today's behaviour differs from the model

**D-1 No backfilling.** A new line never takes capacity an older booking holds, its keep minute included: pass 1 re-places older lines before the new order (D6), and early fill requires the whole cook from now to fit beside every planned booking (A1). The model lets a line take a slot now if it finishes before the next booking, *or delays it by no more than that booking's slack*. Measured cost: scenario 1 (B ready 59 where ~22 was possible at +2), scenario 2 (B waits 18 min beside a free slot for every arrival), scenario 3e (TA1 / TA2 wait 6–7 min with the Tandoor idle), rush day (200 idle unit-minutes while a line waited, 131 of them on the BBQ).

**D-2 Slack is measured to T and the padding is protected; the model spends it.** Today: "the engine works to T … slack is measured from T, so padding is never consumed by other orders" (§3.5.1, D6), and P is used as a cap only by FB-1's shifts. The model's slack is `P − planned ready (+ the partner's hold)` and it is exactly what a backfill may consume. Adopting it changes D6 (a foundation-level decision), not only 03a placement. Consequence for the numbers: today promises break only on overruns longer than the padding (5b), and the price is paid in quotes (avg 42, worst 81 min; the quote doubles through the rush).

**D-3 EF-1's "queued" test reads a sync sibling as if it could fire now.** `earliestLand` gives an unfired sibling `t + prep + cook + carry` whatever its station's load, so a line whose partner is itself stuck in a queue counts as queued and is fired early. In the model that line is *scheduled* (it finishes together with a partner that waits only for capacity). Measured: scenario 4 (S's fish 9 min early), rush day O21 (33 min), O13 (29), O35 (18.5), O31 (18) — the largest single contributors to the 202 food-wait minutes.

**D-4 The order for a freed slot is not "least slack to promise".** Today (`fillOrder`): priority lines (max delay crossed) → frozen → urgent (planned slack ≤ keep) by deadline → `w × waiting` → queued-only lines by planned fire. The model ranks by least slack to P, then adjusts for a partner already cooking, hold time and a per-station order-type weight that may reorder only lines whose promises stay safe. Scenario 4b happens to agree (S's karahi first), because S's planned fire is earlier, not because of its slack or its cooking partner.

**D-5 Weights.** Today they are branch-wide per order type, read only on slot stations, and in overload (§3.5.6) they deliberately shift lateness onto the lower weight with no promise floor beyond `max_late_ms`. The model wants per-station weights (e.g. Tandoor: dine-in above takeaway) that only reorder lines whose promises all stay safe, with least slack overriding them near zero. On the Tandoor today nothing weighs (BQ-2): arrival order plus load packing, so a later takeaway that fits an open load overtakes a dine-in round (3c) — no starvation in these runs, but not by design of a weight.

**D-6 Priority triggers late, not at "slack near zero".** STAB-7 priority starts when a group's projected land passes `T + max_delay_ms` (off unless items carry a max delay; "No limit" = 30 min), i.e. after the line is already late against T. The model's "once a line's slack nears zero it goes first whatever its type" is a forward-looking guard against P.

**D-7 No hold time.** Neither the backfill slack ("plus the hold time of its already-cooking partner") nor the priority adjustment (b) has an input: no per-dish hold / freshness field exists for slot stations; `max_early_ms` (1 min) is a placement window and the batch `freshness_window_ms` a join window.

**D-8 Built-in food wait the model does not address.** D36 serialisation of same-station siblings (O06: 17 min planned at submit) and the 1-min keep cushion on every older sync line (scenarios 1–3e) produce food wait independently of priority.

**Matches the model already:** scheduled lines keep their planned time (EF-1; pickups and held rounds are scheduled); a queued line fires when a unit frees (scenario 4b); FB-1 caps shifts at the promise; FB-2 pulls bookings back on Done; every manual override (boost, Give me more, Start now) is recorded as an event.

## 5. Notes on the measurements

- Start is tapped at the fire and Done exactly at cook end (except the scripted early / late Dones), so these numbers carry no human delay; a real kitchen's overruns and late Starts widen D-1 and D-3.
- "Idle while a line waited" counts scheduled lines too (the backfill opportunity); "… a queued line" counts only lines `isQueued` says should fire, i.e. idle that today's own EF-1 cannot use because of the A1 fit rule.
- One rush day, one seed. The same driver can run more seeds and the 03a §10.6 simulator days (`test/sim`) when the feature's AFTER numbers are measured; the normal gate keeps this small (19 tests, no timing asserts, AD-32).

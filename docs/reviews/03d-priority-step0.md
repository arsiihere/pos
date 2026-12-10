# 03d Smart kitchen priority — build step 0: prototype numbers (BEFORE vs AFTER)

Lane `lane-05/priority-build`, base `origin/module-02b-tk` + `origin/lane-05/engine-priority` (merged). Spec: `docs/specs/03d_Kitchen_Priority_Spec_v1.0.md` (branch `lane-05/priority-spec`, e8f5f0c6), §11 step 0. **Engine package only** (no hub, client, cloud, migration or UI work). The owner decides on the full build from these numbers.

Reproduce: `PRIORITY_SIM_OUT=/some/file.md pnpm vitest run packages/engine/test/priority-after.test.ts` appends every AFTER order table, the gate tables, the batch rows and the pass timings. The tests that hold every number: `priority-before.test.ts` (BEFORE, with 5c added), `priority-after.test.ts` (AFTER, §10.2), `priority-properties.test.ts` (§10.3 P-1 – P-13, AC-S.2). The pinned values are measurements; a missed gate is pinned as missed (nothing is loosened to pass).

## 1. What was built (behind `smart_priority`, default off)

- **Switch and policies** (`src/priority/config.ts`): read from `EngineConfigApplied` payload keys `smart_priority { enabled, padding_reserve_ms, epsilon_ms, keep_spendable, early_pull }`, per-station `levels` and `batch_fire { policy, wait_ms }`, per-line `ItemAdded.hold_ms`. Absent = OFF / Fire now / Normal / hold 0. The fold copies `hold_ms` only when present, so a state without the keys is 03a v1.2.20.
- **Words** (`src/priority/slack.ts`): land, partner, promise P(g), reserve, σ = min(σP, σH).
- **R3** (`src/queued.ts`): with the switch ON, a partner's land is read from when it can actually start (its earliest fit behind the queue ahead of it; a partner on the same slot station cannot use the unit the asking line takes).
- **R2 / R4 / R1 at placement** (`src/priority/place.ts`, `src/plan.ts`): a new group searches earlier targets by moving hidden flexible bookings within each partner's hold and `P − reserve` (backfill), same-order same-station dishes in parallel within hold else T advances (R4), early pull at placement within hold.
- **R5 at the tick** (`src/priority/tick.ts`, `src/tick.ts`): a free unit goes to priority, then σ ≤ ε, then least σ, a higher station level first only while every other candidate keeps σ ≥ 0 (Q-4); one backfill per pass (displaced bookings shift at the fold, `why.displaced`); early pulls (wait ≤ own hold, only if a queued line then starts earlier); `why` on every fire with the switch ON.
- **§3.3a batch policy** (`src/tick.ts`, `src/plan.ts`): Fire now = today; Wait to fill N (a not-full new load fires N after it could start, BF-3); Full loads only (a full load fires, a part load only at the promise guard, `why.rule = promise_guard`, BF-4 / BF-5). Read with the switch ON or OFF on a Waada Guard batch station.

**OFF is today (§10.1):** every existing engine test passes unchanged (engine suite 852 passed: the 807 of before this lane + 45 new), `priority-before.test.ts` unchanged except the new 5c, AC-S.2 (key absent vs `enabled: false` → identical stream), hold times with the switch OFF → identical stream, explicit Fire now → identical stream (OFF and ON).

## 2. BEFORE vs AFTER — §3.12 gates (switch ON, reserve 1 min, Tandoor dine-in Higher, Fire now)

Hold times: Karahi 8, Handi 8, BBQ 5, Tandoor 3, fish 5 min. Honesty gap = average `P − real ready`.

| Scenario | Measure | BEFORE | AFTER | Gate | Verdict |
|---|---|---|---|---|---|
| **5a** +3 overruns | Promises broken | 0 | 0 | 0 | **met** |
| | Average quote | 42 | 43.8 | ≤ 42 | **missed** |
| | Honesty gap | 4.28 | 3.57 | < 4.28 | **met** |
| | Idle while a queued line waited | 23.3 | 12 | < 23.3 | **met** |
| | Food wait | 202 | 88.5 | ≤ 100 | **met** |
| | Worst quote / idle while any line waited / late min | 81 / 200.5 / 0 | 85 / 273 / 0 | reported | — |
| **5b** +8 overruns | Promises broken | 3 | 4 | ≤ 3 | **missed** |
| | Average quote | 42 | 43.8 | ≤ 42 | **missed** |
| | Honesty gap | 3.74 | 3.01 | < 3.74 | **met** |
| | Food wait / worst quote | 231 / 81 | 118.5 / 85 | reported | — |
| **5c** arrivals × 2 | Promises broken | 0 | 0 | 0 | **met** |
| | Average quote | 26.1 | 26.1 | ≤ 24.8 | **missed** |
| | Worst quote | 54 | 43 | ≤ 43 | **met** |
| | Food wait | 141 | 83 | < 141 | **met** |
| | Idle while a queued line waited | 3.0 | 1.0 | < 3.0 | **met** |
| | Honesty gap / late min | 3.39 / 0 | 2.94 / 0 | reported | — |
| **S1** (5 arrivals) | §12.5 table | — | equal in every cell | equal | **met** |
| **S2** (5 arrivals) | §12.5 table | — | equal in every cell | equal | **met** |
| **S4a / S4b** | §12.5 table | — | differs in one place (§4.1) | equal | **missed (spec inconsistency)** |

**OQ-21 (reserve 2 min):** not triggered (5a breaks no promise with 1 min). Measured anyway: 5a and 5b with reserve 2 min give exactly the reserve-1 numbers (5b still 4 broken).

**S4 as measured:** 4a fish 9 → 39 (§12.5: 10 → 40), S karahi 20 → 40, Q 40 → 60, food wait 1 (§12.5: 0); 4b fish 9 → 39, S karahi early-pulled 15 → 35, Q 35 → 55, S ready 39 (§12.5: 40), food wait 4 (5), honesty gap 6.67 (6.3). Broken 0, quotes 42 / 61 as §12.5.

## 3. Batch policy rows (§3.12 extra rows, not gates; switch ON; BF-5: no broken promise)

| Scenario | Policy | Broken | Avg / worst quote | Honesty gap | Idle (N) | … queued | Food wait |
|---|---|---|---|---|---|---|---|
| S3a | Fire now / Wait to fill 3 / Full only 3 | 0 / 0 / 0 | 10.3 / 14.3 / 14.3 (worst 12.5 / 17.5 / 17.5) | 3 / 4 / 1 | 0 / 4 / 7 | 0 / 4 / 7 | 0 |
| S3b | same | 0 / 0 / 0 | 10.3 / 14.3 / 14.3 | 3 / 4 / 1 | 0 / 4 / 7 | 0 / 4 / 7 | 0 |
| S3c | same | 0 / 0 / 0 | 14.4 / 17.6 / 17.6 (worst 20 / 27 / 27) | 3 / 4.83 / 3.17 | 0 / 7 / 11 | 0 / 7 / 11 | 0 |
| S3d | same | 0 / 0 / 0 | 13.4 / 19.1 / 19.1 (worst 18.5 / 27.5 / 27.5) | 3 / 5.67 / 3.33 | 0 / 8 / 12 | 0 / 8 / 12 | 0 |
| S3e | same | 0 / 0 / 0 | 18.3 / 22.1 / 22.1 (worst 23 / 28 / 28) | 3 / 6.86 / 4 | 62 / 62 / 71 (N + K) | 2 / 2 / 5 | 1 / 1 / 2 |
| 5c | Fire now | 0 | 26.1 / 43 | 2.94 | — | 1 | 83 |
| 5c | Wait to fill N = 3 | 0 | 26.4 / 43 | 2.89 | — | 7 | 98 |
| 5c | Full loads only N = 3 | 0 | 26.7 / 43 | 1.25 | — | 31 | 176 |

S3 on Fire now with the switch ON fires every naan when the switch OFF does (3a, 3b, 3d as BEFORE; 3c AC-5.1; 3e D's naan done by `P_D − 1`). P-13: every Full-loads-only part load fired with `why.rule = promise_guard`, and every load member was done by `P − 1` on six seeded days, switch OFF and ON.

## 4. Engine speed (per pass, this machine, cloud VM, not a perf run: AD-32)

| Day | getTickIntents + nextDueAt per pass p50 / p95 | planOrder + fold per submit p50 / p95 |
|---|---|---|
| 5a (ON) | 0.45 / 1.61 ms (72 passes) | 1.75 / 4.58 ms (36) |
| 5c (ON) | 0.11 / 0.26 ms (74 passes) | 0.73 / 1.53 ms (36) |

(5b ON: 0.33 / 1.35 ms per pass, 1.83 / 3.41 ms per submit.) One-off runs inside Vitest with deep-freeze and the upkeep checks of the test kit on every fold; the 03a §7.1 numbers need `pnpm test:perf` on the owner's machine.

## 5. Properties (§10.3)

| Property | Result |
|---|---|
| P-1 no promise broken that OFF keeps | **Does not hold in 3 cases** (six seeded days × overruns 3 and 8): seed 42 ×1 +3 O25 with reserve 1 (kept with reserve 2); 5b O20 and seed 7 ×1 +8 O23 with reserve 1 and 2 (overruns past the padding). |
| P-2 no starvation | Holds with "fits" added (see §6.4); every order ready by P on the days OFF keeps them all, except P-1's seed 42 O25. |
| P-3 capacity | Holds on days without overruns. With overruns, switch OFF as well, a dish starts in a unit an overdue dish still holds (03a: an overdue line's live end is now). |
| P-4 / P-5 backfill bounds, plan ≤ P − reserve | Hold (overruns 0; no backfill moved a frozen, fired, cooking, priority or pickup line). |
| P-6 replay = live | Holds with random toggles and batch policies. |
| P-7 toggle safety | Holds (six toggles a day; no planned land past `P − reserve`, no line late that OFF keeps). |
| P-8 partner can start / P-10 early pull within hold | Hold. Reported: two R3-queued fills wait past their hold (§6.5). |
| P-9 level is safe | Holds. No level choice happens on the rush days (§6.3); exercised on a small 1-slot kitchen. |
| P-11 shadow | Holds at the engine (no engine reads `shadow`; the shadow step is hub work, step 7). |
| P-12 pickup not early | Holds (no pickup line fires before today's engine fires it). |
| P-13 Fire now is today | Holds (stream identical OFF and ON; Wait / Full keep `P − 1`; part loads say `promise_guard`). |

## 6. What in 03d did not work as written

1. **5a / 5b average quote ≤ 42 and 5c ≤ 24.8 are not reached** (43.8, 43.8, 26.1). §12.5 says placement "can only find earlier or equal T except where R4 must advance T". Measured: R3 removes EF-1 early fires that today shorten the Karahi queue (5a O21's karahi fired at 69.5 BEFORE, 34 min early; ON it waits for its Handi partner). That pushes later Karahi bookings and later quotes (5a O30 48 → 68, O10 24 → 32.5, O14 31 → 40), while backfill and R4 win on others (O13 48.5 → 38.5, O28 39.5 → 34.5). Worst quote rises 81 → 85 on 5a. On 5c the quote is unchanged on average (the Handi at ≈ 84 % load sets it) while the worst quote meets its gate (54 → 43). §12.5's own floor for 5c is ≈ 24.4, so the 0.4-min margin was not realistic once R3 holds dishes back.
2. **5b: 4 broken (gate ≤ 3); P-1 fails.** 5b O20: the smart quote is 1 min tighter (P 125.5 vs 126.5) and an 8-min Handi overrun lands it at 127. Reserve 2 min changes nothing here (the tighter P comes from placement, not the reserve). Seed 42 ×1 +3 O25: a later backfill moved its BBQ 1 min (inside the 1-min reserve), then a 3-min overrun (= the padding) made it 1 min late; reserve 2 min keeps it. P-1 as written ("every order with ready ≤ P OFF has ready ≤ P ON") is not met with reserve 1 even at +3 overruns.
3. **ε = padding − reserve.** With the defaults (padding 3, reserve 1, ε 2), every line on plan has σP = 2 = ε, so R5's "near zero" step ranks every on-plan line before any level choice. On the rush days no `level` choice is ever made (at ε 2 min or 30 s). Levels only act where several lines wait for one freed unit. PL-1 / OQ-5 should say whether ε is meant to be below `padding − reserve`.
4. **P-2 has no "fits".** Seed 7 at 118 min: a Karahi unit is free for 8 min and a queued line with σ = ε needs 24 min; it cannot take the unit without moving bookings that cannot move. P-2 is checked as "a free unit it can finish in".
5. **R3 does not move a batch partner.** Seed 42 O12 / O13: a BBQ dish is R3-queued (its naan partner could start now) and fills a free unit, but the naan load keeps its time, so the dish waits 7 and 8.5 min against a 5-min hold. R3 / R1 do not say whether the partner must follow, or whether such a fill counts as an early pull bounded by the hold.
6. **§12.5 S4 vs S2 +19.** §12.5 S4 has S's fish firing at 10 (R3). The engine fires it at 9: the fish is eligible at `d − max_early_ms` (EF-1 eligibility, kept by R5 §3.6), and R3 allows the start because its karahi can start by 20. §12.5 S2 +19 itself relies on that eligibility fill (A's karahi 19 → 39). One of the two tables must change; measured S4 is otherwise as §12.5 (S ready 39 instead of 40, food wait 1 / 4 instead of 0 / 5).
7. **Engine state not versioned.** `hold_ms` and `why` are optional fields the prototype reads through casts. `ENGINE_STATE_VERSION` (v7), the `@pos/events` schemas (K-1, K-3) and the `EngineLine` type are step 1 / 2 work.
8. **Prototype limits (not in the numbers' favour or against):** immediates are not searched by the smart placement; a batch station is not backfilled at placement (only at the tick under Fire now); moved bookings keep a smart anchor (deadline = new fire + keep) so 03a pass 1 does not pull them back, instead of B-4's "keep the deadline".

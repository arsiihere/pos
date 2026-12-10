# 03d Smart kitchen priority — build steps 0, 0.5 and 0.6: prototype numbers (BEFORE vs AFTER)

**Step 0.6 (owner rulings on step 0.5, 2026-12-10: measurement and gate changes only, no new engine rules) is section
00 below. Step 0.5 (section 0) and step 0 (sections 1 – 6) are kept as the record.** Engine rules are the step-0.5
rules; the one code change is the default R3 tolerance, `quality`, picked by the owner's decision rule (00.2).
All numbers: reserve 2 min, ε 1 min, Tandoor dine-in Higher, Fire now; minutes. Pinned in
`packages/engine/test/priority-after.test.ts` (`PINS`) and `priority-properties.test.ts`.

## 00. Step 0.6

### 00.1 New metrics under the three R3 tolerances (ruling 1)

Food past hold = Σ / max over every dish of max(0, ready − its Done − its own hold). Honesty split: late = ready after
the promise P (per order), early = ready before P; average over all 36 orders and p90.
Total food wait and the old honesty gap are info only (not gates).

| Day | Run | past hold Σ / max | late avg / p90 / Σ | early avg / p90 | broken | avg / worst quote | info: food wait / gap |
|---|---|---|---|---|---|---|---|
| 5a | BEFORE | 57 / 25 | 0 / 0 / 0 | 4.28 / 7.5 | 0 | 42 / 81 | 202 / 4.28 |
| 5a | quality | **1 / 1** | 0 / 0 / 0 | 3.04 / 4 | 0 | 43.8 / 85 | 76.5 / 3.04 |
| 5a | balanced | 8.5 / 3 | 0 / 0 / 0 | 4.96 / 7 | 0 | 40.3 / 77 | 152.5 / 4.96 |
| 5a | speed | 35.5 / 22 | 0 / 0 / 0 | 3.64 / 5.5 | 0 | 39.8 / 77.5 | 177 / 3.64 |
| 5b | BEFORE | 74 / 25 | 0.32 / 0 / 11.5 | 4.06 / 7.5 | 3 | 42 / 81 | 231 / 3.74 |
| 5b | quality | **23 / 6** | 0.47 / 4 / 17 | 2.96 / 4 | 4 | 43.8 / 85 | 106.5 / 2.49 |
| 5b | balanced | 31 / 8 | 0.26 / 0 / 9.5 | 4.72 / 7 | 3 | 40.3 / 77 | 176.5 / 4.46 |
| 5b | speed | 54.5 / 22 | 0.38 / 2 / 13.5 | 3.46 / 5.5 | 4 | 39.8 / 77.5 | 207 / 3.08 |
| 5c | BEFORE | 23 / 14 | 0 / 0 / 0 | 3.39 / 6 | 0 | 26.1 / 54 | 141 / 3.39 |
| 5c | quality | **1 / 1** | 0 / 0 / 0 | 2.89 / 4 | 0 | 26.6 / 44 | 76 / 2.89 |
| 5c | balanced | 13 / 3 | 0 / 0 / 0 | 3.86 / 6 | 0 | 25.6 / 41 | 149 / 3.86 |
| 5c | speed | 17 / 14 | 0 / 0 / 0 | 3.0 / 4 | 0 | 25.5 / 41 | 125 / 3.0 |

Where the remaining past-hold minutes come from: quality's 1 min on 5a / 5c is one dish whose partner was Done late
inside the harness script; 5b's 23 are the 8-min overruns (a finished partner waits for the overrunning dish).
Balanced's are early fires whose partner then lands later than planned (the every-6th line Done 3 min early moves
the partner's real land, not its plan), plus 5b's overruns.

### 00.2 The decision rule (ruling 2): the default is QUALITY

Balanced stays default only if food past hold = 0 **and** late minutes ≤ BEFORE on 5a, 5b and 5c. Balanced's late
minutes pass (0 / 9.5 ≤ 11.5 / 0), but its food past hold is 8.5 (5a), 31 (5b) and 13 (5c), not 0. So the default
becomes **quality** (`SMART_DEFAULTS.r3_tolerance = 'quality'`), with its quote gate "≤ BEFORE + 5 %". Pinned as a test
(`decision reasons`).

### 00.3 P-1 reworded (ruling 3)

- **Overruns up to the padding (0 and 3 min; six seeded days × three tolerances = 36 runs): no case.** Asserted empty.
- **Overruns beyond the padding (8 min): exceptions, pinned with their numbers** (minutes from open):

| Day | Tolerance | Order | P OFF | ready OFF | P ON | ready ON | late ON |
|---|---|---|---|---|---|---|---|
| seed 2026 ×1 +8 (5b) | balanced | O20 | 126.5 | 126 | 122.5 | 124.5 | 2 |
| seed 2026 ×1 +8 (5b) | **quality** | O20 | 126.5 | 126 | 125.5 | 129.5 | 4 |
| seed 2026 ×1 +8 (5b) | speed | O20 | 126.5 | 126 | 123 | 125 | 2 |
| seed 42 ×1 +8 | **quality** | O13 | 72.5 | 69.5 | 72.5 | 76.5 | 4 |
| seed 7 ×1 +8 | **quality** | O23 | 130.5 | 125 | 121 | 125 | 4 |

5b O20 is the accepted one. Under the new default (quality) there are two more, both +8 days: seed 42 O13 (same P as
OFF; strict R3 holds its BBQ for the naan load, then the 8-min overrun lands on it) and seed 7 O23 (quoted 9.5 min
tighter than OFF, ready at the same minute). **For the owner:** accept these two as overrun exceptions like O20, or not.

### 00.4 S5 — small kitchen, levels decide (ruling 4)

One Karahi station, one slot, levels dine-in Higher / takeaway Normal (switch ON, platform defaults). A line Z holds
the pan; three lines wait: Q0 takeaway (cook 8), Q1 dine-in (cook 9), Q2 takeaway (cook 10), hold 8.

| Pan freed at | Fires (minute, line, why) | Orders (P, ready) | Late |
|---|---|---|---|
| +6 | 6 Q1 **level**; 15 Q0 planned; 23 Q2 queued | Q0 26 / 23, Q1 35 / 15, Q2 45 / 33 | none |
| +10 | 10 Q0 queued; 18 Q1 queued; 27 Q2 queued | Q0 26 / 18, Q1 35 / 27, Q2 45 / 37 | none |

At +6 the level decides: dine-in Q1 goes first and Q0 still lands 3 min before P. At +10 the level is refused (Q1
first would put Q0 past P − reserve), so least slack decides: the safety condition working. Pinned. On 5a / 5c levels
still make 0 choices (accepted).

### 00.5 Batch partner not re-planned (ruling 5)

Kept and pinned: seed 42 (overrun 0) O12 / O13, the BBQ waits for its naan load and the load keeps its time.
Quality: O12 BBQ fires 52.5, naan 61.5; O13 BBQ 55.5, naan 65.5 (food wait ≤ 5 = the naan hold). Balanced: BBQ 48.5 /
51.5, naan 59.5 / 63.5.

### 00.6 Final gate table for the spec bump (default quality, reserve 2, ε 1, Fire now)

| Day | Gate | BEFORE | AFTER | Bound | |
|---|---|---|---|---|---|
| 5a | promises broken | 0 | 0 | 0 | met |
| 5a | average quote | 42 | 43.8 | ≤ BEFORE + 5 % (44.1) | met |
| 5a | late minutes Σ | 0 | 0 | ≤ BEFORE | met |
| 5a | food past hold Σ | 57 | 1 | ≤ BEFORE (target 0) | met |
| 5a | queued idle | 23.3 | 2 | < BEFORE | met |
| 5b | promises broken | 3 | 4 | ≤ BEFORE | **missed** (O20, the accepted exception) |
| 5b | average quote | 42 | 43.8 | ≤ BEFORE + 5 % (44.1) | met |
| 5b | late minutes Σ | 11.5 | 17 | ≤ BEFORE | **missed** (+5.5: O20 late 4, new; O04 late 4 vs 2.5 OFF) |
| 5b | food past hold Σ | 74 | 23 | ≤ BEFORE (target 0) | met |
| 5c | promises broken | 0 | 0 | 0 | met |
| 5c | average quote | 26.1 | 26.6 | ≤ BEFORE + 5 % (27.4) | met |
| 5c | worst quote | 54 | 44 | ≤ 43 | **missed by 1 min** (balanced / speed: 41) |
| 5c | late minutes Σ | 0 | 0 | ≤ BEFORE | met |
| 5c | food past hold Σ | 23 | 1 | ≤ BEFORE (target 0) | met |
| 5c | queued idle | 3 | 0 | < BEFORE | met |

Batch rows on 5c (not gates; no broken promise): Wait to fill N = 3 broken 0, avg / worst quote 26.8 / 44; Full loads
only N = 3 broken 0, 27.2 / 45. S1 / S2 / S4 under the defaults: no broken promise (pinned `small defaults`); under
the §12.5 policies they equal §12.5 (S4 fish 9 → 39, accepted). OFF: every existing engine test and every BEFORE test
unchanged (engine suite 869 passed).

Pass timings (this cloud VM, not a perf run), getTickIntents + nextDueAt p50 / p95 ms: 5a quality 0.22 / 0.49,
5c quality 0.09 / 0.17; submit plan + fold 5a 1.30 / 2.87, 5c 0.49 / 1.00.

### 00.7 Left for the owner before the spec bump

1. 5b under quality: broken 4 > 3 (O20, the accepted exception) and late Σ 17 > 11.5 (O20 4 new; O04, late OFF too,
   4 vs 2.5), all on the 8-min-overrun day (beyond the padding). Accept as the overrun exception, or scope those two
   gates to overruns ≤ padding (5a and 5c meet them).
2. 5c worst quote 44 vs ≤ 43 under quality (1 min). Keep the bound or set it for quality (e.g. ≤ 44).
3. Accept seed 42 O13 and seed 7 O23 as P-1 overrun exceptions (00.3).
4. Then the 03d bump: `r3_tolerance` policy (default quality), reserve 2, ε 1, the overrun guard, the gate set above,
   P-1 as reworded, S5, the batch-partner rule (dish waits), the S4 row.

## 0. Step 0.5

### 0.1 What changed (owner rulings 1 – 5)

1. **R3 tolerance**, platform policy `smart_priority.r3_tolerance`: `quality` (strict R3, wait 0), `balanced` (DEFAULT:
   a dish may fire before its partner can start if its expected wait stays within its own hold; the expected wait is
   read against the partner's *planned* land, since the partner is not re-planned), `speed` (today's early fire, 03a
   EF-1). `src/queued.ts`.
2. **Promise safety:** `padding_reserve_ms` default 2 min; a backfill (placement or tick) on a station with an overrun in
   progress (a cooking line past start + prep + cook) spends no padding: the moved group's land is capped at T
   (`landCap`, `src/priority/slack.ts`).
3. **ε = 1 min** default (`epsilon_ms`).
4. **R3 and batch partners:** a batch partner lands when its load is planned to land; the prototype does not re-plan the
   load, so the dish fires early only if its wait for that load is within tolerance ("or the dish doesn't fire").
   Seed 42 O12 / O13 no longer wait past their hold.
5. **Gates:** average quote on 5a / 5b / 5c no worse than BEFORE (5c ≤ 26.1); P-2 with "fits"; S4 fish 9 → 39 accepted.
   §12.5 lives on `lane-05/priority-spec`; this lane does not edit the spec (the S4 row to record there: fish 9 → 39,
   S ready 39 in 4b, food wait 1 / 4).

S1 / S2 / S4 still equal §12.5 (S4 as accepted) when run with the policies §12.5 was worked with (reserve 1, ε 2,
strict R3); under the new defaults they are pinned as measured (below). OFF is unchanged: engine suite 859 passed.

### 0.2 BEFORE vs AFTER under "balanced" (the default; reserve 2, ε 1, Fire now)

| Scenario | Measure | BEFORE | AFTER | Gate | Verdict |
|---|---|---|---|---|---|
| 5a | Promises broken | 0 | 0 | 0 | met |
| | Average quote | 42 | 40.3 | ≤ 42 | met |
| | Honesty gap | 4.28 | 4.96 | < 4.28 | **missed** |
| | Idle while a queued line waited | 23.3 | 10 | < 23.3 | met |
| | Food wait | 202 | 152.5 | ≤ 100 | **missed** |
| | Worst quote (reported) | 81 | 77 | — | — |
| 5b | Promises broken | 3 | 3 (O04 2.5, O20 2, O26 5) | ≤ 3 | met |
| | Average quote | 42 | 40.3 | ≤ 42 | met |
| | Honesty gap | 3.74 | 4.46 | < 3.74 | **missed** |
| 5c | Promises broken | 0 | 0 | 0 | met |
| | Average quote | 26.1 | 25.6 | ≤ 26.1 | met |
| | Worst quote | 54 | 41 | ≤ 43 | met |
| | Food wait | 141 | 149 | < 141 | **missed** |
| | Idle while a queued line waited | 3.0 | 7 | < 3.0 | **missed** |

### 0.3 The three R3 tolerances (reserve 2, ε 1, Fire now)

| | quality | **balanced** | speed |
|---|---|---|---|
| 5a broken / avg quote / worst | 0 / 43.8 / 85 | 0 / 40.3 / 77 | 0 / 39.8 / 77.5 |
| 5a honesty gap / food wait / queued idle | 3.04 / 76.5 / 2 | 4.96 / 152.5 / 10 | 3.64 / 177 / 11 |
| 5a gates missed | avg quote | gap, food wait | food wait |
| 5b broken / avg quote / gap | 4 / 43.8 / 2.49 | 3 / 40.3 / 4.46 | 4 / 39.8 / 3.08 |
| 5b gates missed | broken, avg quote | gap | broken |
| 5c avg / worst quote | 26.6 / 44 | 25.6 / 41 | 25.5 / 41 |
| 5c food wait / queued idle / gap | 76 / 0 / 2.89 | 149 / 7 / 3.86 | 125 / 2 / 3.0 |
| 5c gates missed | avg quote, worst quote | food wait, queued idle | none |

No tolerance meets every gate. Quality wins food wait and honesty, loses quotes; speed wins quotes and meets every 5c
gate, but breaks 4 on 5b and doubles 5a's food-wait limit. Balanced meets the quote and promise gates but misses
honesty gap (it fires earlier than the quote assumed: orders are ready further before P) and food wait.

### 0.4 P-1 (no promise broken that today's engine keeps)

Six seeded days (seeds 2026 / 7 / 42, arrivals × 1 and × 2) × overruns +3 and +8 × three tolerances:

- **balanced (default) and speed: one case — 5b O20** (seed 2026 × 1, +8): an 8-min Handi overrun (5 past the padding)
  on an order the smart plan quoted 4 min tighter than OFF (P 122.5 vs 126.5) and fired 1.5 min sooner (99.5 vs 101);
  ready 124.5, 2 min late. OFF kept it with 0.5 min to spare (P 126.5, ready 126). Only a looser quote would keep it.
- quality: also seed 42 × 1 +8 O13 and seed 7 × 1 +8 O23 (8-min overruns).
- With +3 overruns (= the padding) no case is left: step 0's seed 42 O25 is kept by reserve 2 + the overrun guard.

### 0.5 Level choices

0 on 5a and 0 on 5c under every tolerance — and still 0 with dine-in Higher on every station, at ε 1 min and 30 s.
Cause: on the rush the free-unit choice almost never has two candidates of different levels (5a: of ~160 choices,
158 had one candidate, 2 had two of the same level). ε also matters: with padding 3 and reserve 2, every on-plan line
has σ = 1 min = ε, so it is ranked "near zero" before any level step. Levels act where several lines wait for one freed
unit (P-9's small kitchen: 1 level choice at ε 1 min and 30 s, every other line kept σ ≥ 0).

### 0.6 S1, S2, S4 under the defaults (measured; no broken promise)

S1 (all five arrivals): B never backfills (A's karahi would land at P_A − 1, past P − 2); A's karahi is early-pulled
12 → 32 (fish waits 8 = hold), B 32 → 52; average quote 48 / 44 / 41.5 / 40.5 / 39.5 for +2 / 10 / 15 / 17 / 19;
food wait 8. S2: +2 and +10 as §12.5 (B 2 → 22, 10 → 30); +15 / 17 / 19 B 20 → 40 with A early-pulled 12 → 32.
S4a: S fish waits 5; S4b: as §12.5 with food wait 0 and gap 8.

### 0.7 Batch rows and timings

S3 on Fire now (defaults): 3a – 3d fire as BEFORE; 3e D's naan fires 12 instead of 14 (balanced R3: 2 min early within
its 3-min hold), average quote 16.6 (18.3), every takeaway 2 min sooner. Wait to fill / Full loads only: 0 broken;
quotes as step 0. 5c Wait to fill N = 3: 0 broken, avg / worst quote 26.5 / 41, food wait 162, queued idle 43; Full
loads only: 0 broken, 26.5 / 41, food wait 193, queued idle 55.

Per pass (balanced, cloud VM, Vitest, not a perf run): 5a 0.31 / 0.73 ms p50 / p95, plan + fold 1.04 / 1.85 ms;
5c 0.13 / 0.24 ms, plan + fold 0.58 / 0.88 ms.

### 0.8 Left before the full build

- **Owner decision on the gates the default misses** (honesty gap 5a / 5b, food wait 5a / 5c, queued idle 5c) — or on
  the default tolerance (speed meets every 5c gate; quality meets food wait and honesty).
- **P-1 for 5b O20**: no rule here keeps it short of quoting looser than OFF when an overrun beats the padding by 5.
- **Levels** have no effect on the §3.12 rush; a decision whether that is acceptable or the gate set needs a level case.
- **Batch partner re-plan** (ruling 4's first option) is not built: the dish waits instead.
- 03d text: R3 tolerance policy, reserve 2, ε 1, overrun guard, batch-partner rule, gates, S4 row (spec bump).
- Build steps 1 – 2 work: `@pos/events` schemas for `hold_ms` / `why` / policies, `ENGINE_STATE_VERSION` v7.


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

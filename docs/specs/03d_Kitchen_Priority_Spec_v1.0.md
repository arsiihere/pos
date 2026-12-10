# 03d Smart Kitchen Priority — Spec v1.0 (FINAL, owner rulings 2026-12-10)

> **Status: v1.0 FINAL** (owner rulings 2026-12-10 applied; lane `lane-05/priority-spec`). Next: hostile review in a fresh session (pipeline step 4), then the plan. Built from the owner-approved model of 2026-12-10 (§3.0), the owner's revision of rules 1–2 and answers OQ-1 – OQ-15 of the v1.0 draft (commit `3881220b`, kept in git history; §12.3 records each answer), and the BEFORE report `docs/reviews/03a-priority-sim.md` (branch `lane-05/engine-priority` @ `ca385648`, tests `packages/engine/test/priority-before.test.ts`, driver `priority-before-kit.ts`). Base: `module-02b-tk`, **03a v1.2.20**, 01a v2.16, 01b v1.18, 01c v1.7, 02b v1.0.54, 03b v1.0.33, Foundation v1.18. Docs only; nothing is built. §12.5 is the hand-calculated reachability check of the release gates; it raises three new questions (§12.4) for the owner before the build lane starts.

### Changes from the v1.0 draft (owner, 2026-12-10)

| Ruling | Where |
|---|---|
| **Revision of rules 1–2:** a backfill may push a booking past its `T` by up to its partner dish's hold time and may use the promise padding, always leaving 1 min of padding: `P` is never broken by a plan. A booking with no partner moves only within its padding minus 1 min. Was (draft): never past `T`, padding protected. | §2.4, §3.3 B-2, §12.5 S1 |
| OQ-1 — the switch is a paid **plugin** (`smart-kitchen-priority`, depends on the Kitchen engine plugin; catalog spec from lane plugins-spec); per-branch setting under it; numeric choices are **platform policies** (admin-editable per branch, not shown to the owner); owner-facing settings are only hold time and station weights | §3.1, §3.1a |
| OQ-2 keep margin may be spent · OQ-3 hold time and `max_early_ms` both stay · OQ-4 scheduled lines may be pulled early within their own hold · OQ-5 ε = 2 min · OQ-6 slack includes the partner's hold · OQ-7 back to back within hold, else a later `T` · OQ-8 Higher / Normal / Lower, default Normal, pilot data Tandoor dine-in Higher · OQ-9 Waada Guard only · OQ-10 item → category preset → 0; pilot categories pre-filled · OQ-11 "why" on KDS too · OQ-12 5b gates only broken promises · OQ-13 gate on the queued-only idle · OQ-14 03d stays separate · OQ-15 confirmed with the revision · Foundation v1.19 packing note approved | §3, §12.3 |
| Pilot readiness: three gates before the pilot runs with the switch on | §3.13 |

---

## §1. Header

| | |
|---|---|
| Module | 03d Smart Kitchen Priority: the paid plugin `smart-kitchen-priority` that changes how `@pos/engine` (03a) places and fires waiting lines on Waada Guard stations |
| Version | **v1.0 FINAL** |
| Depends on | Plugin catalog / entitlement spec (lane plugins-spec, coming separately) and its **Kitchen engine** plugin; 03a v1.2.20 (engine, `isQueued`, EF-1, FB-1, FB-2, STAB-7); 01a v2.16 (stations, categories, menu items, snapshot V4); 01c v1.7 (§4.3 `ItemAdded`); 02b v1.0.54 (writes `ItemAdded`); 03b v1.0.33 (Pass, KDS) |
| Inherits | Shared Standards from Foundation v1.18 §6, not redefined |
| Stories | Owner model "Smart kitchen priority" (2026-12-10), kitchen stories K0–K11 below; E4 "Hold-and-fire dispatch" (P1) as the base it changes |
| Rigor | T2 (CLAUDE.md). Concurrency is unchanged (one writer, pure engine). The risk is a scheduling bug that breaks a promise today's engine keeps; the property tests (§10.3) and the three pilot gates (§3.13) are the guard. |

**In scope:** the plugin switch and its platform policies; R1–R6 when ON; the per-station order-type level; the hold time per dish; the "why this first" line on the Pass and KDS; what is recorded; the switch changed mid-day; the release gate (R7); pilot readiness; tests.

**Out of scope (v1.0):** the plugin catalog, entitlement, billing and the platform-admin screens (plugins spec); per-cook attribution at KDS screens ("who's on this station" at shift start); learned cook / hold times (E4 P2); EDF and FIFO stations (OQ-9: unchanged); reports that read the new data (07).

**Global product rule (owner).** Every rule reads a station's **kind and settings** (`station_type`, `policy`, capacity, `completion_mode`, `is_counter`, the new levels) and an item's settings (serve mode, cook time, hold time). No rule reads a station's, category's or item's **name**. "Tandoor", "Karahi", "naan" here are examples only; pilot values are data (§3.7, §3.8).

---

## §2. Existing architecture that must not change

1. **OFF = 03a exactly.** With the switch OFF (plugin not held, or the branch setting off, or the snapshot key absent) every placement, fire, event and number is 03a v1.2.20's. `priority-before.test.ts` and every existing 03a test pass unchanged.
2. **Pure engine, events only** (03a §2.1, D44, D45). The switch and policies are read from `state.config` (set by `EngineConfigApplied`), never from a clock or a host flag; replay rebuilds the same state.
3. **A promise shown never moves** (03a P-2, D13). `T` and `P` are written into `OrderPlaced` and never recomputed.
4. **`P` is never broken by a plan** (owner revision 2026-12-10). A backfill may use a booking's promise padding (`P − T`) but always leaves at least the **padding reserve** (platform policy `padding_reserve_ms`, default 1 min): no planning decision of this spec lands a group later than `P − reserve`. Overruns, late Starts and boosts can still make an order late, as today (FB-1 caps shifts at `P`). This replaces, with the switch ON, 03a D6's "padding is never consumed by other orders" and "the last keep of an older line is never given to a newer order" (OQ-2); Foundation v1.19 note K-7.
5. **No booking exceeds capacity** (03a test 97). **No re-plan writes an event** (D13). **The freeze window holds** (D15: only boost and a capacity change move a frozen line; R2 never moves one).
6. **Real times stay the truth** (03a EF-2). `ItemStarted.started_at`, `ItemDone.done_at`, `source`, `actor_id`, `device_id` are what happened; nothing here infers or invents a Start or a Done.
7. **Manual overrides win and are recorded:** boost (`OrderBoosted`), Give me more (`FireDispatched { reason: 'pulled' }`), the Pass's Start now (03b KQ18-4), expedite.
8. **One writer, one tick loop, one reducer** (03a §2.2, §2.3, §2.6). No new tick.

---

## §3. Domain rules

### 3.0 The model (owner, 2026-12-10, as revised) and words

1. *Scheduled vs queued:* SCHEDULED lines (finish together with other lines, or timed to a promise) fire at their planned time; QUEUED lines (`isQueued`: waiting only for capacity) fire as soon as capacity frees. A scheduled line may be pulled into a freed slot early when it then waits no longer than its own hold time (OQ-4).
2. *Backfilling (revised):* a new line may take a slot now if it finishes before the next reserved booking on that slot, or pushes that booking later by no more than the hold time of the booking's partner dish, using the promise padding if needed but always leaving 1 min of it: `P` is never broken. A booking with no partner moves only within its padding minus 1 min. The keep margin may be spent (OQ-2).
3. *A dish never fires early while its finish-together partner can't start:* fire it when the partner can actually start.
4. *Two dishes of one order on the same station cook in parallel* when slots are free; back to back only when the first dish's wait stays within its hold time; otherwise `T` moves later (OQ-7).
5. *Freed capacity goes by least slack to the promise first* (slack includes a cooking partner's hold, OQ-6); then a per-station order-type level reorders only among lines whose promises all stay safe; once a line's slack is within ε (2 min) it goes first whatever its type. Manual Start now / boost overrides and is recorded.
6. *Hold time per dish:* item setting → its category's preset → 0.
7. *Release gate* on the simulated Friday rush (§3.12).

| Word | Meaning |
|---|---|
| Line, group, `T`, `P`, `d(L)`, keep, freeze, hidden / frozen / fired / cooking | As 03a §3.2–§3.4 |
| **Booking** | the planned interval of a hidden line (slot station) or a hidden load (batch station) |
| **Partner** of a line L | another open line of L's sync group (an immediate line has none) |
| **Land** `land(L)` | planned `fire + prep + cook + carry`; the real Done + carry once done |
| **Hold time** `h(L)` | how long L, once finished, may wait for its partners without losing quality (§3.8) |
| **Partner wait** of p | `group land − land(p)` |
| **Promise slack** `σP(L, t)` | `P(g) − reserve − (group land if L fires at t)` |
| **Hold slack** `σH(L, t)` | `min over L's partners p that are cooking or done of (h(p) − (land(L fired at t) − land(p)))`; `+∞` when none |
| **Slack** `σ(L, t)` | `min(σP, σH)` (OQ-6) |
| **Near zero** | `σ ≤ ε`, ε = platform policy `epsilon_ms`, default **2 min** (OQ-5) |
| **Level** `lv(S, type)` | the station's order-type level: Higher / Normal / Lower (§3.7) |
| **Smart station** | a `waada_guard` station of a branch with the switch ON (OQ-9) |

### 3.1 The switch (S-1 – S-5)

**Story K0.** *A restaurant pays for "Smart kitchen priority" for one branch. The kitchen should think harder about who goes next, and it must be possible to turn it off for that branch the same evening without anyone losing an order or a promise.*

- **S-1 Plugin.** Smart kitchen priority is the paid plugin **`smart-kitchen-priority`** in the plugin / entitlement catalog (plugins spec, coming separately). It **depends on the Kitchen engine plugin**: a branch can hold it only while it holds Kitchen engine. The catalog, how a branch comes to hold a plugin, billing and the platform-admin screens are the plugins spec's.
- **S-2 Effective switch.** `ON ⇔ the branch holds smart-kitchen-priority ∧ its per-branch setting enabled = true`. The per-branch setting lives **under the plugin** (stored with the branch's plugin record, plugins spec), default `true` once the plugin is granted (**OQ-19**, §12.4 if the plugins spec prefers `false`). It is **not** on the owner's settings pages in v1.0: owner-facing settings are only hold time and station levels (OQ-1). Whoever edits plugin settings (platform admin) turns it on or off per branch.
- **S-3 To the hub.** The cloud snapshot builder writes the effective value and the policies as the optional key `engine_settings.smart_priority: { enabled: boolean, epsilon_ms, padding_reserve_ms, keep_spendable, early_pull }` (absent = OFF, R29). `EngineConfigApplied` folds it into `state.config.smart_priority`. A plugin grant, revoke or setting change bumps that branch's `config_version` (plugins spec, S8 pattern).
- **S-4** OFF: §2.1. ON: R1–R6 on every smart station; every other 03a rule stays as §3.10 lists.
- **S-5** The switch never changes a recorded fact (`OrderPlaced.T / P`, `FireDispatched`, `ItemStarted`, `ItemDone`); mid-day changes: §3.11.

**AC-S.1** Given a snapshot with no `smart_priority` key, when BEFORE scenarios S1–S5 run, then every number and fire / done time equals the BEFORE table.
**AC-S.2** Given the same seeded rush with the key absent and with `enabled: false`, then the event streams are identical after the envelope ids.
**AC-S.3** Given a branch that holds the plugin with `enabled: true` but no longer holds Kitchen engine, then the snapshot's effective `enabled` is `false`.
**AC-S.4** Given the owner app, then no page shows the switch or a policy; the station levels and hold times show only when the branch holds the plugin.

### 3.1a Platform policies (PL-1 – PL-3)

- **PL-1** Numeric choices of this spec are **policies with defaults**, platform-admin editable **per branch**, never shown to the owner (OQ-1):

  | Policy | Default | Range | Used by |
  |---|---|---|---|
  | `epsilon_ms` (ε, "slack near zero") | 120 000 (2 min, OQ-5) | 0 – 600 000 | R5 Q-3 |
  | `padding_reserve_ms` (padding always left) | 60 000 (1 min) | 0 – the smallest padding of the branch | §2.4, R2 |
  | `keep_spendable` | `true` (OQ-2) | boolean | R2 B-3 |
  | `early_pull` | `true` (OQ-4) | boolean | R1, R5 |

- **PL-2** Stored with the branch's plugin record (plugins spec); validated there; delivered by S-3. An absent policy key on the hub reads the default.
- **PL-3** Changing a policy is a config change like the switch (§3.11 applies).

### 3.2 R1 — Scheduled vs queued, and the early pull (Q-R1)

**Story K1.** *A table orders a fish (40 min) and a karahi (20 min) "to come together": the karahi should not go on at the start. A takeaway karahi waits for nothing but a free pan, so it goes on the moment one frees. And when a pan frees five minutes early, the table's karahi may go on early, if it will then sit no longer than a karahi can sit.*

**Rule.** 03a v1.2.20 EF-1 is the base: a waiting line is **queued** at t when it is late only because of its station's queue (`isQueued`), else **scheduled**. A scheduled line fires at its planned fire; a queued line is a candidate for freed capacity at any now. With the switch ON:

- R3 changes the partner test (a partner's land is read from when it can actually start).
- **Early pull (OQ-4, policy `early_pull`).** When a unit **frees** (a line leaves the station: Done, served, void, removed, moved to stock), a scheduled line of that station is a candidate for it when, fired now, its finished dish waits for its group no longer than its own hold time: `group land − land(L fired now) ≤ h(L)`. "Frees" is literal: a unit idle since before the line was planned is not "freed" (§12.4 OQ-18 asks whether to widen it).
- Which candidate takes the unit is R5's.

**AC-1.1** Given a takeaway karahi Q waiting behind a busy single slot, when the slot frees and no other candidate has less slack, then Q fires at that instant.
**AC-1.2** Given the fish + karahi table with the karahi planned at 20 and no unit freeing, then the karahi fires at 20 (`why.rule = 'planned'`).
**AC-1.3** Given scenario 4b (one Karahi slot frees at 15; S's karahi planned 20 for its fish landing 40, hold 8), then S's karahi is pulled to 15 (waits 5 ≤ 8, `why.rule = 'early_pull'`).
**AC-1.4** Given a line with `h = 0`, then it is never pulled early.
**AC-1.5** Given a pickup order held to its pickup (03a §3.5.8), then its lines are scheduled and none fires early because a slot freed: the pickup is not a partner dish, so a held pickup line is **never** early-pulled.

### 3.3 R2 — Backfilling (B-1 – B-7)

**Story K2.** *The only karahi pan sits empty while a table's karahi is booked to start later, timed to its 40-minute fish. A walk-in orders a karahi. The cook says: "I can do his now; the table's karahi goes on three minutes late, the fish waits two minutes, that's fine for a fish, and the table still gets it before we promised." The screen should let him — but never if it would break what the table was promised.*

**Rule.** With the switch ON, a line X (a new order's line at placement, or a queued line at a tick) may take a unit now (slot) or the station now (batch) when either:

- **B-1 (gap)** X's whole cook interval from now ends before the next booking that unit holds; or
- **B-2 (bounded push)** every booking `b` that X's interval overlaps can be moved later by `Δb` with all of:
  - (a) `b` is **hidden**: not frozen, fired or cooking (D15); not a priority line (03a §3.5.7), not boosted, not a held pickup line;
  - (b) **partner's hold:** when `b` has partners, after the move every partner `p` of `b` waits no longer than its own hold time: `group land' − land(p) ≤ h(p)` — so `b` may land past its `T` by up to its partner's hold (OQ-15);
  - (c) **padding reserve:** `b`'s group lands no later than `P(g) − padding_reserve_ms` — the promise is never broken by the plan;
  - (d) **no partner:** a booking with no partner (an immediate line, or the only open line of its group) moves only within its padding minus the reserve: group land' ≤ `P − padding_reserve_ms`;
  - (e) capacity is never exceeded; every booking pushed in turn passes (a)–(d) too.
- **B-3 Keep margin.** With `keep_spendable` (default true, OQ-2) the keep cushion of an older line may be spent by B-2 within (b)–(d). Pass 1 still places older lines at `d − keep` (owner, 10 Dec 2026, golden 29).
- **B-4 Events.** A backfill at **placement** (`planOrder`) is a re-plan: no event for the moved bookings (D13); they keep their `T`, `P` and deadline. A backfill at a **tick** fires X with `FireDispatched { reason: 'early_fill', why: { rule: 'backfill', displaced: [{ order_item_id, by_ms }] } }` and moves the displaced bookings in the same fold.
- **B-5** Which line backfills when several could is R5's order.
- **B-6 Batch.** A booking is a whole load; moving it moves every member, so (b)–(d) are checked for every member's group. Whether a batch backfill may run a **part load** (fewer units than fit) is **OQ-17** (§12.4: on BEFORE 3e it costs later orders throughput).
- **B-7** The partner's hold `h(p)` is the D25 copy on the line (§3.8); `h = 0` means p's group cannot be pushed past p's land.

**AC-2.1 (gap)** Given one slot with a booking at 30 and a queued 10-min line at 5, then it fires at 5 and the booking stays at 30.
**AC-2.2 (S1, owner case)** BEFORE scenario 1 (one Karahi slot; A: fish 40 + karahi 20 together, `T_A` 40, `P_A` 43, A's karahi booked 19 → 39; fish hold 5; B: karahi 20):
- **B at +2:** B fires on arrival, 2 → 22; A's karahi moves to 22 → 42: 2 min past `T_A`, the fish waits 2 ≤ 5, A lands 42 ≤ `P_A − 1` = 42. B: `T` 22, `P` 25.
- **B at +10, +15, +17, +19:** B waits (A's karahi would land 50 / 55 / 57 / 59: the fish would wait 10 / 15 / 17 / 19 > 5, and past `P_A − 1`): B 39 → 59 as BEFORE.
**AC-2.3 (S2, keep spent)** BEFORE scenario 2 (two Karahi slots, Z busy to +20; A's karahi 19 → 39 by the keep cushion): for B at +2, +10, +15 A's karahi moves 19 → 20 (lands 40 = `T_A`, keep spent) and B fires on arrival (done 22 / 30 / 35). For B at **+17 and +19** A's karahi is **frozen** (fire 19 ≤ now + 2 min), so B fires at 20, done 40, as BEFORE.
**AC-2.4 (frozen)** No backfill moves a booking within `freeze_ms` of its fire.
**AC-2.5 (hold)** Given a booking whose cooking partner has `h` 2 min and would wait 3, then the backfill is refused.
**AC-2.6 (reserve)** Given a booking whose group would land at `P − 30 s` with reserve 1 min, then the backfill is refused; with the policy at 0 it is allowed to `P`.
**AC-2.7 (no partner)** Given an immediate booking with padding 3 min, then a backfill may push it at most 2 min past its `T`.
**AC-2.8 (no event at placement)** A submit whose placement backfills has no event for the moved bookings, and replay reproduces their fires.

### 3.4 R3 — Never early while the partner can't start (P-1 – P-3)

**Story K3.** *A table orders a karahi and a handi together. The handi station is full for half an hour. Today the karahi goes on at once "because the handi could land sooner" and sits on the pass for 33 minutes (rush O21). The karahi should go on when the handi can actually start.*

- **P-1** In `isQueued` (03a EF-1, "a slower partner"), an unfired partner `p`'s land from `t` is `earliestStart(p, t) + prep + cook + carry`: the earliest fit of `p` on its station (or best allowed station, 03a §3.5.5) **against the fixed lines and every booking ahead of p in that station's queue**, not `t`. A cooking partner's land is its live end.
- **P-2** So a line whose partner cannot start is **scheduled**: it fires no earlier than the planned placement allows, i.e. `max_early_ms(L)` before its group (OQ-3: `max_early_ms` stays the placement window in v1.0; the hold time governs only R1's early pull, R2 and R4).
- **P-3** When the partner's station frees earlier (Done, void), FB-2 pulls the partner and the line follows at the next pass.

**AC-3.1 (S4a)** One Karahi slot; X karahi 0 → 20; S at +1: fish 30 + karahi 20 together; Q karahi at +2. Then S's fish fires at **10** (BEFORE 1), done 40; S's karahi 20 → 40; food wait 0 (BEFORE 9).
**AC-3.2 (S4b)** X done at 15: S's fish still fired at 10; S's karahi early-pulled 15 → 35 (R1, waits 5 ≤ 8); Q 35 → 55; food wait 5 (BEFORE 4). Q cannot backfill at 15: it would push S's karahi to 35 → 55 (the fish would wait 15 > 5, past `P_S − 1`).
**AC-3.3** In the rush, no sync line fires while a partner's real earliest land is later than its own land + `max_early_ms` (property P-8).

### 3.5 R4 — Same station, same order (L-1 – L-3)

**Story K4.** *A family orders two handis; the station has two burners. Today one handi cooks after the other "because another booking is in the way", and the first waits 17 minutes (O06). Cook both together when two burners are free; one after the other only if the first can wait; otherwise tell the customer honestly that it takes longer.*

In the hold-and-fire loop (F §4.7, 03a §3.5.1 step 4) and in pass 1, with the switch ON:

- **L-1** Lines of one group on one station are placed **in parallel** (each ending at `T − carry`) at a candidate `T` where units for all are free together.
- **L-2** F §4.7 D36 packing (back to back) is used when the first-finished sibling's partner wait is ≤ its hold time.
- **L-3** Otherwise the loop **advances `T`** to the next candidate (an honest, longer quote), never placing food to wait past its hold (OQ-7).

**AC-4.1** Two 18-min handis (hold 8) on a 2-unit station, free together from 21 but one unit booked 38 → 56 by another order: packing (21 → 38, 38 → 56) would make the first wait 17 > 8, so `T` advances to the first instant both units are free together; partner wait 0.
**AC-4.2** Packing with a 3-min wait and `h` 5 → packed as today.
**AC-4.3** Rush O06: food wait ≤ 8 (BEFORE 17).

### 3.6 R5 — Who gets a freed slot (Q-1 – Q-7)

**Story K5.** *The tandoor frees. Waiting: a takeaway due in 25 minutes, a dine-in round for a table already eating, and a takeaway due in 4 minutes. The 4-minute one first. Between the other two this kitchen wants the table's bread first. But a takeaway must never wait forever behind tables.*

At each tick, for each smart station with a free unit (slot) or free station (batch), the candidates are: the queued lines (R1, R3's test), the lines eligible today by `d − max_early_ms` (03a §3.6.1 item 2), the early-pull candidates (R1) and the backfill candidates (R2). One per free unit (batch: one load with its pull-ins), in this order:

- **Q-1 Overrides** (boost, Give me more, Start now, expedite) are not candidates; they happen first, as today.
- **Q-2 Priority lines** (03a §3.5.7), in the PR-4 order.
- **Q-3 Near zero:** every candidate with `σ ≤ ε` (2 min), by `σ`, then arrival, then `order_item_id`, whatever its type.
- **Q-4 Least slack, then level among the safe.** Let `y` be the least-`σ` candidate. A candidate `x` with a higher level may go first only if, taking `x` now and then the rest in least-slack order, every candidate keeps `σ ≥ 0`. Among safe choices: higher level, then least `σ`, then arrival, then `order_item_id`. (The item's `weight_pct` and the branch weights are not read here; they stay in §3.5.6 overload.)
- **Q-5 Batch:** loads ranked by their binding member; levels reorder loads among safe ones (replaces BQ-2's "weights order nothing" on smart stations); freshness join, `max_early_ms` cap and pull-in order unchanged.
- **Q-6 No starvation:** a line whose `σ` reaches ε is taken at the next free unit before any level decision (P-2).
- **Q-7 Recorded:** every fire states which step chose it (`FireDispatched.why`, §3.9).

**AC-5.1** BEFORE 3c (five takeaways vs one dine-in round): fire order as BEFORE (putting D first breaks TA2 / TA3's promises).
**AC-5.2** A busy Tandoor with dine-in Higher, a takeaway round (σ 20) and a dine-in round (σ 12, arrived later), both safe: the dine-in fires first (`why.rule = 'level'`).
**AC-5.3** Same station, dine-in rounds every 2 min and one takeaway: the takeaway fires at the first free station after its `σ ≤ 2 min` and is ready by `P`.
**AC-5.4** A priority line and a near-zero line on one station: the priority line first.
**AC-5.5** A boost while another line has σ 0: the boost wins (`OrderBoosted` with the actor); the other follows at the next free unit.

### 3.7 Per-station order-type level (W-1 – W-5)

**Story K6.** *On the tandoor this restaurant serves tables first; on the grill, takeaways first because riders wait at the door. The owner says this per station.*

- **W-1 Where.** Cloud `stations` gains `level_dine_in`, `level_takeaway`, `level_delivery`, `level_parking`, each `TEXT NOT NULL DEFAULT 'normal' CHECK (IN ('higher','normal','lower'))` (OQ-8). Branch-level data (01a S8). Snapshot `stations[]` gains the optional `levels: { dine_in?, takeaway?, delivery?, parking? }` (absent = all `normal`, R29).
- **W-2 Read** only by R5 (Q-4, Q-5) on smart stations.
- **W-3 Defaults:** Normal for every order type on every station. **Pilot data** (not product code): the pilot's Tandoor station is set to dine-in = Higher by the pilot setup data, entered by the owner or support through the station form (never inferred from the name).
- **W-4 UI (owner app, `#/stations`, station form).** Shown only when the branch holds the plugin: section **"Who goes first when this station frees up"**, one row per order type the branch uses, a select **Higher / Normal / Lower**. Help line: "Only decides between orders that will all still be on time. An order close to its promise always goes first." English and Urdu (01a S49).
- **W-5** An unknown value → `400 VALIDATION_FAILED` (no new code).

**AC-W.1** No levels set → snapshot omits `levels`; R5 reads all Normal.
**AC-W.2** Tandoor dine-in Higher → one `config_version` bump for the branch; the hub's next `EngineConfigApplied` carries it.
**AC-W.3** Switch OFF → a level change changes no fire.

### 3.8 R6 — Hold time per dish (H-1 – H-6)

**Story K7.** *Naan goes leathery in three minutes; a karahi is fine for eight; daal and nihari for ten; fried fish five; chai two. The screen should know, so it never parks a naan, but does not panic about a daal.*

- **H-1 Meaning.** `hold_ms`: how long a finished dish may wait for its partners without losing quality. Read by R1 (early pull), R2 (B-2 b), R4 (L-2) and `σH`. Never a promise, never a cook time; `max_early_ms` stays as it is (OQ-3).
- **H-2 Where.** Tenant-level menu data in the cloud (01a S8, every branch bumps):
  - `categories.hold_ms INT NULL CHECK (BETWEEN 0 AND 3600000)`: the category preset;
  - `menu_items.hold_ms INT NULL` (same check): the item's own value;
  - **effective** = item ?? category ?? **0** (OQ-10). 0 = the dish never waits: its group is never pushed past it, and it is never pulled early.
  - The snapshot item carries the effective `hold_ms: number` (optional key, absent = 0, R29), built in the existing items statement (+0 queries; the build confirms the count against 01a §6.1).
  - 02b copies it onto `ItemAdded.hold_ms` (D25 copy, like `max_delay_ms`); the engine reads `EngineLine.hold_ms`.
- **H-3 Presets (owner list).** The category form offers "Hold time" with preset chips **Bread 3 · Grill / tikka 5 · Fish 5 · Curry (karahi / handi) 8 · Slow-cooked (daal / nihari / paye) 10 · Tea / drinks 2 · Custom** and a minutes field. A preset is a value the owner picks; nothing matches category names. **Pilot data:** the pilot's categories ship pre-filled with these presets in its setup data (OQ-10), reviewed by the owner.
- **H-4 Item override.** Item form, Kitchen section: "Hold time: from category (n min)" with an override field (minutes, stored as ms). Shown only when the branch holds the plugin (tenant data: shown when any branch of the tenant holds it).
- **H-5 Migration.** One cloud migration `NNNN_kitchen_priority.sql` (number at merge, README "Migration numbers"; next free today 0030): the four `stations.level_*`, `categories.hold_ms`, `menu_items.hold_ms`; release bump `UPDATE branches SET config_version = config_version + 1;` (0017 pattern). The plugin record, its per-branch setting and policies are the plugins spec's migration. **No hub migration** (the hub reads the snapshot in memory; the new event fields are optional payload fields).
- **H-6 Engine state.** `EngineLine.hold_ms: number` (absent on an old event = 0), `state.config.smart_priority` (switch + policies), `state.config.station_levels`: `ENGINE_STATE_VERSION` 6 → **7** (a v6 snapshot is skipped and the log replayed, 03a §3.12).

**AC-H.1** Category 8, item empty → snapshot `hold_ms: 480000`, copied onto `ItemAdded`.
**AC-H.2** Category changed to 5 while an order is open → the open line keeps 8 (D25).
**AC-H.3** Item and category empty → effective 0; that dish's group is never pushed past it.
**AC-H.4** An old `ItemAdded` without `hold_ms` folds with 0 and replays to the same state.

### 3.9 What is recorded (RC-1 – RC-5)

**Story K8.** *Next month the owner wants to see whether it helped: were tables served sooner, did food wait less, how often did the screen jump a takeaway ahead. The report must show what really happened.*

- **RC-1** Real Start / Done times and their actor (03a EF-2) are the only source for "when food was ready" and "who". Nothing is inferred beyond today's `single_tap` / `auto_done`.
- **RC-2** `FireDispatched` gains an **optional** `why` (additive, no upcaster; written only with the switch ON):
  `why: { rule: 'planned' | 'queued' | 'early_pull' | 'backfill' | 'near_zero' | 'least_slack' | 'level' | 'priority', slack_ms: number | null, partner_order_item_id: string | null, displaced: { order_item_id: string, by_ms: number }[] }`.
  Computed at the fire from recorded state, never typed by a person. Manual fires keep their existing records.
- **RC-3** Placement moves write no event (D13); a report derives them from `OrderPlaced` targets and `FireDispatched` times.
- **RC-4** The switch and policy values in force are in `EngineConfigApplied` (with `config_version`); who changed them is the plugins spec's audit.
- **RC-5** Available to a later report (07): quote, real ready, late vs `P`, food wait from real Dones, `why.rule`, displaced minutes, overrides by actor. Per-cook attribution at KDS screens is future.

**AC-RC.1** A backfill at a tick → `why.rule = 'backfill'` with `displaced`; the displaced fires match `by_ms`.
**AC-RC.2** Switch OFF → no `why`.
**AC-RC.3** A partner fired but not started → no Start is recorded; the "why" line says "fired n min ago".

### 3.10 Interaction with existing settings (switch ON)

| Setting / rule (03a unless noted) | ON | Notes |
|---|---|---|
| Promise padding (D6, first half) | **Replaced:** usable by R2 down to `padding_reserve_ms` (1 min) | §2.4; Foundation note K-7. |
| Keep margin `min_slack_keep_ms` (D6, second half) | **Spendable** by R2 (policy `keep_spendable`, default yes) | Pass 1 still places at `d − keep`. |
| Freeze `freeze_ms` (D15) | **Keep** | R2 never moves a frozen line. |
| Max delay / priority (STAB-7) | **Keep** | Q-2. |
| Branch weights `weight_*_pct`, item `weight_pct` | **Keep** in §3.5.6 overload and pass 1 ties; **not read** by R5 (levels instead) | Follow-up / expedite unchanged. |
| Boost, Give me more, Start now, expedite | **Keep** | §2.7. |
| Early fill EF-1 (A1 fit rule) | **Replaced** on smart stations by R1–R5 | A1 → R2 bounds. |
| `isQueued` | **Keep**, R3's partner test | |
| `max_early_ms` | **Keep** (OQ-3) | Revisit after the pilot. |
| `freshness_window_ms` | **Keep** | |
| D36 packing (F §4.7) | **Replaced** by R4 | Foundation v1.19 note K-7 (approved). |
| FB-1, FB-2, cascade D42 | **Keep** | FB-1 may still use padding R2 left: see §12.5 risk. |
| Overload §3.5.6, `max_late_ms` | **Keep** | |
| Policies EDF, FIFO | **Unchanged** (OQ-9) | |
| Routing, alternates, `reserve_units` | **Keep** | |
| Pickup orders (§3.5.8) | **Keep** | Held lines are never moved by R2 nor early-pulled. |
| `completion_mode`, `is_counter`, EF-2 notices, slip, `returns_boost` | **Keep** | |

### 3.10a "Why this first" on the Pass and KDS (Y-1 – Y-4)

**Story K9.** *The expediter sees the tandoor making a table's naan before an older takeaway. One line under the card says why: "T3's fish has been cooking 18 min."*

- **Y-1** With the switch ON, a Pass card (03b) and a KDS ticket (03b; OQ-11) whose line was fired by a rule other than `planned` show **one line** from `FireDispatched.why` (never recomputed on the screen):

  | `why.rule` | English (Urdu in the same keys) |
  |---|---|
  | hold slack decided (`partner_order_item_id` set) | "{table}'s {partner} has been cooking {n} min" / "… was ready {n} min ago" / "… fired {n} min ago" (not started; RC-1) |
  | `near_zero`, `least_slack` | "{table} is due in {n} min" |
  | `level` | "{order_type} first on {station}" |
  | `backfill` | "Fits before {table}'s {item}" |
  | `early_pull` | "{station} freed up early" |
  | `queued` | "Was waiting for a free {station}" |
  | `priority`, boost, Start now | as today (03b marks) |

- **Y-2** `{n}` = whole minutes from recorded times at render.
- **Y-3** One line, truncated, never reflows the card (03b DN rules).
- **Y-4** OFF: no line.

**AC-Y.1** A backfill before T5's karahi booking → Pass and KDS read "Fits before T5's Karahi".
**AC-Y.2** A fish started 18 min ago (real `started_at`) whose partner was chosen by hold slack → "T3's Fish has been cooking 18 min".

### 3.10b Promises and quotes when ON (QP-1 – QP-4)

- **QP-1** A new order's `T` is found by the same placement (03a §3.5.1) with R2 and R4: earlier when it can backfill, later when R4 must advance `T` (L-3).
- **QP-2** `P = T + padding` as today; the submit response, token, receipt and the 03a L-* late rules are unchanged.
- **QP-3** Older orders' `T` and `P` never move. A backfill may make an older group's planned land later than its `T` but never later than `P − reserve` (§2.4).
- **QP-4** OFF: today's quote.

### 3.11 Switch or policy changed mid-day (M-1 – M-5)

**Story K10.** *At 8 pm the switch is turned on for the branch. Nothing already on a pan moves; no promise changes; the next decisions get smarter. At 9 pm it is turned off: the same.*

- **M-1** The new value reaches the hub through config sync, folded by `EngineConfigApplied` (03a §3.11): replay-safe, applies from that event's `recorded_at`.
- **M-2** Fired, cooking, done and frozen lines never move because of the switch. Hidden bookings keep their fires until the next re-plan or tick of their station; the switch triggers no re-plan by itself and writes no event besides `EngineConfigApplied`.
- **M-3 ON → OFF.** Lines fired by R1 / R2 / R5 stay fired. A booking pushed by a backfill may be planned past its `T` (never past `P − reserve`): today's pass 1 then treats it as a late line and §3.5.6 places it (as after an overrun); FB-1 keeps it within `P`. Parallel siblings stay. No line is planned past `P − reserve` because of the toggle (P-7).
- **M-4 OFF → ON.** Existing bookings become R2 targets from the next pass, each with its own bounds; `why` starts on the next fire.
- **M-5** A promise shown before the change keeps its value.

**AC-M.1** Random toggles on a rush day → replay equals live at every event (P-6).
**AC-M.2** ON → OFF at t → no line fired before t changes; no group's planned land passes `P − reserve` after t because of the toggle.

### 3.12 R7 — Release gate (owner, OQ-12, OQ-13)

**Story K11.** *The owner will not sell a switch that breaks promises. On the same simulated Friday rush it must keep every promise today's engine keeps, quote shorter waits, use idle pans for waiting orders, and stop food waiting on the pass.*

On the **same harness** as BEFORE (`priority-before-kit.ts`, seed 2026, 36 orders, the same early / overrun pattern), switch ON, default policies, Tandoor dine-in Higher:

| Measure (BEFORE report §1) | BEFORE | Gate |
|---|---|---|
| Promises broken, 5a (+3 min overruns) | 0 | **≤ 0** |
| Promises broken, 5b (+8 min overruns) | 3 | **≤ 3** (5b's other numbers are reported only, OQ-12) |
| Average quote `P − placed`, 5a | 42 | **≤ 30** — see §12.5 and **OQ-16**: not reachable on this rush |
| Idle unit-minutes while a **queued** line waited, 5a | 23.3 | **< 23.3** (OQ-13) |
| Food wait (Σ partner waits), 5a | 202 | **≤ 100** |
| Idle while any line waited (broad), 5a | 200.5 | reported only (OQ-13) |

plus every property of §10.3 and AC-S.1 / AC-S.2. A missed gate is reported with the numbers; nothing in the rules is loosened to pass (CLAUDE.md).

### 3.13 Pilot readiness (owner, 2026-12-10)

The pilot runs with the switch ON only after **three gates**, in order:

1. **Simulation:** the §3.12 release gates and every §10.3 property test green on the build.
2. **Kitchen QA round on the laptop** (hub + KDS + Pass on one machine, scripted like 03a QA rounds): the fish / karahi together case (S1 shapes), the Tandoor dine-in vs takeaway case (levels, starvation), overruns (FB-1 with padding spent by R2), and a short rush; findings in `docs/reviews/03d-qa1.md`.
3. **Shadow week at the pilot restaurant:** the switch's engine runs on the real orders **in shadow** — it only shows what it would do (a separate read-only view: its planned fires, its "why" lines) — while the kitchen runs on today's engine; afterwards its choices are compared with what the kitchen did (real Start / Done). Shadow mode is a hub capability this spec needs but does not yet define: its shape (a second pure engine state folded from the same log with the switch ON, never writing events; where it is shown; how the comparison is reported) is **OQ-20**, to be specified before gate 3.

---

## §4. Contracts

### 4.1 Consumes

03a: `EngineState`, `applyEvent`, `planOrder`, `getTickIntents`, `isQueued`, `earliestFit` / `latestFit`, FB-1 / FB-2, STAB-7. Plugins spec: "branch holds plugin X", the per-branch setting and policies, the grant / revoke bump. 01a snapshot V4. 02b `ItemAdded` writer. 03b Pass and KDS.

### 4.2 Exposes

- `@pos/engine`: same API; behaviour switched by `state.config.smart_priority.enabled`. One new pure helper: `slackOf(state, line, t)`. The "why" is computed in the tick and stored on the event.
- Events: `FireDispatched.why?`, `ItemAdded.hold_ms?`. No new event type, command, endpoint or error code.

### 4.3 Requirements carried

| To | Requirement |
|---|---|
| Plugins spec | Plugin `smart-kitchen-priority` depends on Kitchen engine; per-branch `enabled` and the four policies of §3.1a with their defaults and ranges; platform-admin editing; audit; a grant / revoke / edit bumps the branch's `config_version`; the snapshot builder writes `engine_settings.smart_priority` (S-3). |
| 07 | RC-5 fields; nothing to build now. |

### 4.4 Changes to other specs (R26, R34; applied by version bump)

| Row | Spec | Change |
|---|---|---|
| K-1 | **03a v1.2.20 → v1.3.0** | D65 "Smart kitchen priority: 03d"; `ENGINE_STATE_VERSION` 7, `EngineLine.hold_ms`, `config.smart_priority`, `config.station_levels`; pointers in §3.5.1, §3.5.3, §3.6.1 item 2 ("ON: 03d R1–R5"); EF-1 partner test per R3 when ON; §3.11 the new config parts; `ItemAdded.hold_ms?` (03a owns the schema); `FireDispatched.why?`; D6 note (ON: §2.4, B-3). OFF text unchanged. |
| K-2 | **01a v2.16 → next** | Migration (H-5); `stations.level_*`, `categories.hold_ms`, `menu_items.hold_ms`; snapshot keys `stations[].levels`, `items[].hold_ms`, `engine_settings.smart_priority` (written from the plugins spec's data); owner pages: `#/stations` levels (W-4), `#/menu` category presets and item override (H-3, H-4), each shown only with the plugin; i18n keys. |
| K-3 | **01c v1.7 → next** | §4.3 `ItemAddedV1.hold_ms: number` (optional; D25 copy). |
| K-4 | **02b v1.0.54 → next** | Copies the snapshot item's `hold_ms` onto `ItemAdded`. |
| K-5 | **03b v1.0.33 → next** | "Why" line on the Pass card and the KDS ticket (Y-1 – Y-4). |
| K-6 | Plugins spec (new) | §4.3 row above. |
| K-7 | **Foundation v1.18 → v1.19** (packing note **approved by the owner 2026-12-10**) | §4.7 D36: "With Smart kitchen priority ON (03d R4) same-station siblings cook in parallel; back to back only within the first one's hold time, else `T` moves later." D6 / promise note per the owner's revision of rules 1–2: "With Smart kitchen priority ON a backfill may use a booking's padding down to a 1-min reserve (platform policy) and the keep margin; `P` is never broken by a plan (03d §2.4)." |
| K-8 | README | Module map row 03d; migration name at merge. |

---

## §5. Data model and migrations

### 5.1 Cloud — `NNNN_kitchen_priority.sql` (forward-only; number at merge)

```sql
ALTER TABLE stations
  ADD COLUMN level_dine_in  TEXT NOT NULL DEFAULT 'normal' CHECK (level_dine_in  IN ('higher','normal','lower')),
  ADD COLUMN level_takeaway TEXT NOT NULL DEFAULT 'normal' CHECK (level_takeaway IN ('higher','normal','lower')),
  ADD COLUMN level_delivery TEXT NOT NULL DEFAULT 'normal' CHECK (level_delivery IN ('higher','normal','lower')),
  ADD COLUMN level_parking  TEXT NOT NULL DEFAULT 'normal' CHECK (level_parking  IN ('higher','normal','lower'));
ALTER TABLE categories ADD COLUMN hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000);
ALTER TABLE menu_items ADD COLUMN hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000);
UPDATE branches SET config_version = config_version + 1;   -- release delivery (0017 pattern)
```

Pilot data (Tandoor dine-in Higher, category presets) is entered through the owner pages or a reviewed setup-data script for the pilot tenant, never inferred from names. The plugin record, `enabled` and the policies: plugins spec.

### 5.2 Hub

No migration. `ENGINE_STATE_VERSION` 7; fixtures `engine-log.v7.json` / `engine-state.v7.json`; v6 fixtures stay.

### 5.3 Upcasters

None: `ItemAdded.hold_ms` (absent = 0) and `FireDispatched.why` are optional.

---

## §6. Endpoints, commands and events

No new endpoint or command. Existing routes gain fields (Zod bodies, existing error codes):

| Route | Owner | New field |
|---|---|---|
| `POST` / `PATCH /v1/admin/branches/:branch_id/stations[/:station_id]` (01a §6.9) | 01a | `levels: { dine_in?, takeaway?, delivery?, parking? }` |
| `POST` / `PATCH /v1/admin/categories` (01a §6.13) | 01a | `hold_ms: number \| null` |
| `POST /v1/admin/menu-items`, `PATCH …/:item_id` (01a §6.14, §6.15) | 01a | `hold_ms: number \| null` |

Plugin and policy routes: plugins spec. Events: `FireDispatched.why?`, `ItemAdded.hold_ms?`; `EngineConfigApplied` carries the new config parts. 03d stays a separate spec despite the README size budget (owner, OQ-14).

---

## §7. Cross-cutting

- **7.1 Performance.** 03a §7.1 budgets stand (p99 ≤ 50 ms per submit). R2's search is bounded per free unit by the bookings its interval overlaps on that station; R5 by one station's candidates. Measured only by `pnpm test:perf` on the owner's machine / pilot hardware; no timing assert in the normal gate (AD-32).
- **7.2 Logging.** Backfill, early pull and level decisions log at `debug` with `order_item_id`, `why.rule`, `slack_ms` (no PII).
- **7.3 Folder placement.** `packages/engine/src/priority/` (smart rules); the switch read in `tick.ts` / `plan.ts` / `queued.ts`; tests beside the BEFORE files.

## §8. Client contract

Owner app: W-4 (`#/stations`), H-3 / H-4 (`#/menu`), shown only with the plugin. Hub Pass and KDS: Y-1. Strings `owner.kitchenPriority.*`, `pass.why.*`, `kds.why.*`, English and Urdu. No owner page shows the switch or a policy.

## §9. Error catalogue additions

None (validation reuses `400 VALIDATION_FAILED`). Plugin refusals are the plugins spec's.

---

## §10. Tests

### 10.1 OFF is today (every 03d commit)

1. Every existing 03a engine and hub test, unchanged.
2. `priority-before.test.ts` unchanged.
3. AC-S.2: the key absent vs `enabled: false` → identical event stream.

### 10.2 Before / after scenarios (`packages/engine/test/priority-after.test.ts`, same driver)

Expected AFTER values are the hand calculation of §12.5 (S1, S2, S4) and the rule-derived outcomes below; a test that disagrees is investigated, not edited to pass.

| Scenario | AFTER assertion |
|---|---|
| S1 | AC-2.2 (B at +2 backfills; +10 … +19 as BEFORE); §12.5 table |
| S2 | AC-2.3 (+2, +10, +15 backfill; +17, +19 frozen, as BEFORE); §12.5 table |
| S3a, 3b, 3d | Fire order as BEFORE |
| S3c | AC-5.1 |
| S3e | Per OQ-17 (part-load backfill): asserts whichever the owner picks; D's naan never past `P_D − 1` |
| New S3f / S3g | AC-5.2 / AC-5.3 |
| S4a / S4b | AC-3.1 / AC-3.2; §12.5 table |
| New S6 (O06 shape) | AC-4.1, AC-4.2 |
| S5a, S5b | §3.12 gate table; full order tables to `PRIORITY_SIM_OUT` |

### 10.3 Property tests (the same harness and the 03a §10.6 simulator days, seeded; small in the normal gate, AD-32)

- **P-1 No promise broken that today's engine keeps:** same script OFF and ON; every order with `ready ≤ P` OFF has `ready ≤ P` ON.
- **P-2 No starvation:** no line with `σ ≤ ε` waits while a unit of its station is free or is taken by a Q-4 level choice; every order is ready by `P` on days OFF keeps them all.
- **P-3 Capacity** never exceeded.
- **P-4 Backfill bounds:** no backfill moves a frozen, fired, cooking, priority, boosted or held pickup line; after a backfill every partner waits ≤ its hold and every group's planned land ≤ `P − reserve`; a booking with no partner stays within `P − reserve`.
- **P-5 Promise never broken by a plan:** every planned land ≤ `P − reserve` except after a disturbance (overrun, capacity drop, boost, priority), as 03a.
- **P-6 Replay** with random toggles and policy changes equals live.
- **P-7 Toggle safety:** a toggle never makes a planned land pass `P − reserve`.
- **P-8 Partner can start** (R3).
- **P-9 Level is safe:** every `why.rule = 'level'` fire leaves every other candidate's `σ ≥ 0`.
- **P-10 Early pull within hold:** every `early_pull` fire's dish waits ≤ its hold (planned).

### 10.4 Hub, cloud, client

Cloud: migration, routes, S26 no-op writes, snapshot keys (levels branch bump, hold times tenant bump, `smart_priority` from the plugin record). Hub: `EngineConfigApplied` with the switch, policies and levels; `why` stored and replayed; Pass and KDS lines. Client: levels and hold-time fields shown only with the plugin; no switch or policy on owner pages; English and Urdu. E2E: one Pass card and one KDS ticket with a "why" line on a seeded ON branch.

---

## §11. Build order (for the plan)

0. **Rush prototype first** (owner's request, §12.5): R1–R5 behind the switch in the engine only, run on the S5 harness, numbers to the owner; the rest of the build starts after the owner rules on OQ-16 – OQ-18.
1. Data: migration, wire schemas, snapshot keys, 02b copy. 2. Engine state v7, the switch read, OFF proofs. 3. R3 + R4. 4. R2 at placement, then at the tick. 5. R1 early pull + R5 + levels. 6. `why` + Pass / KDS line. 7. AFTER scenarios, properties, gate run, report. Then pilot gates 2 and 3 (§3.13).

---

## §12. Definition of Done, answered questions, new questions, reachability

### 12.1 Definition of Done

§10.1 green on every commit; all §3 ACs and §10.3 properties green; §3.12 gates met (or the owner's OQ-16 ruling applied) and reported; normal gate and CI green; pilot gates 2 and 3 passed before the pilot runs ON.

### 12.2 Checklist

- [ ] OFF identical · [ ] R1–R6 ACs · [ ] S-, PL-, W-, H-, RC-, Y-, QP-, M- ACs · [ ] P-1 – P-10 · [ ] gate table · [ ] K-1 – K-8 applied by version bump · [ ] pilot gates 1–3

### 12.3 Answered (owner, 2026-12-10)

| # | Answer | Applied in |
|---|---|---|
| OQ-1 | Paid plugin `smart-kitchen-priority` (depends on Kitchen engine); per-branch setting under it; numeric choices are platform policies, admin-editable per branch, not shown to the owner; owner-facing: hold time and station levels only | §3.1, §3.1a |
| OQ-2 | A backfill may spend the keep margin | B-3, PL-1 |
| OQ-3 | Hold time and `max_early_ms` both stay in v1.0; revisit after the pilot | P-2, H-1 |
| OQ-4 | A scheduled line may be pulled into a freed slot early if it then waits ≤ its own hold | R1, PL-1 |
| OQ-5 | ε = 2 min, a platform policy | §3.0, PL-1 |
| OQ-6 | Slack includes the cooking partner's hold | §3.0 `σ` |
| OQ-7 | Back to back within the first dish's hold, else `T` later | R4 |
| OQ-8 | Higher / Normal / Lower; default Normal; pilot Tandoor dine-in Higher in its data | §3.7 |
| OQ-9 | Waada Guard only | §3.0, §3.10 |
| OQ-10 | Item → category preset → 0 (never pushed); pilot categories pre-filled | §3.8 |
| OQ-11 | "Why" on KDS too | §3.10a |
| OQ-12 | 5b: only broken promises ≤ BEFORE; the rest reported | §3.12 |
| OQ-13 | Gate on queued-only idle (< 23.3); the broad 200.5 reported | §3.12 |
| OQ-14 | 03d stays separate | §6 |
| OQ-15 | Confirmed with the revision of rules 1–2 | B-2 |
| — | Foundation v1.19 packing note approved | K-7 |

### 12.4 New questions for the owner (from the reachability check and the rulings)

| # | Question | Why |
|---|---|---|
| **OQ-16** | **The "average quote ≤ 30" gate cannot be met on this rush by any ordering rule** (§12.5). What should the quote gate be? Options: (a) "≤ BEFORE" plus a stated target per scenario S1 / S2 (where the switch cuts quotes 42 → 33); (b) quote honesty: average `P − ready` (BEFORE 4.3 min, worst 8.5) must drop, so promises match reality; (c) keep ≤ 30 but on a rush the kitchen can carry (e.g. the same orders with one more Karahi and Handi unit); (d) a fixed cut, e.g. ≤ 38. | The rush asks for ~1.5× the Karahi and ~1.7× the Handi capacity; quotes there are set by the queue, not by the order. |
| **OQ-17** | On a batch station, may a backfill fire a **part load** (fewer pieces than fit)? On BEFORE 3e a 4-naan takeaway fired alone at 12 (allowed by the revised rule) pushes D's naan 14 → 17 and makes the next four takeaways 3–5 min later than today, because the oven ran half empty. Options: (a) part loads allowed; (b) a batch backfill only as a full load, or only when it delays no later load. | Throughput vs one customer. |
| **OQ-18** | Early pull (OQ-4) only when a unit **frees** (literal, this spec), or also on a unit that has been idle, and at placement? Wider: S1 B at +10 would be ready at 52 instead of 59 (A's karahi pulled to 12, waiting 8 = its hold). | More food wait within hold vs shorter waits. |
| **OQ-19** | When a branch is granted the plugin, is its per-branch setting `enabled` on (this spec's default) or off until someone turns it on? | Plugins spec convention. |
| **OQ-20** | Shadow mode for pilot gate 3 (§3.13): a second engine state with the switch ON folded from the same log, writing nothing; where shown; how compared. Needs its own short spec (or a 03d v1.1 section) before gate 3. | Not defined anywhere yet. |
| **OQ-21** | **Overrun risk on 5a:** a backfill may leave a group only 1 min of padding; an overrun of +3 min (every 8th line in 5a) on such a group breaks its promise by up to 2 min, where BEFORE absorbed it. The 5a gate is "broken ≤ 0". If the prototype breaks promises this way: raise the reserve for 5a-like days (policy), or accept? | The gate may fail for this reason alone. |

### 12.5 Reachability of the release gates (hand calculation, 2026-12-10)

Method: the final rules applied by hand to BEFORE scenarios S1, S2, S4 (cook times, capacities, arrivals and policies as the BEFORE harness: padding 3, keep 1, freeze 2, reserve 1, fish hold 5, karahi hold 8); measures as BEFORE report §1 (idle on the studied station K, window first order → last Done). For S5, a capacity bound computed from the BEFORE rush table (`PRIORITY_SIM_OUT` of `priority-before.test.ts`, re-run 2026-12-10, 19 / 19 green) with a small list-scheduling script (scratch, not committed). **These are expectations, not measurements;** build step 0 (§11) measures them.

**S1 — one Karahi slot** (A: fish 0 → 40, karahi booked 19 → 39, `T` 40, `P` 43; B karahi 20)

| B at | B fires → done | A karahi | Broken | Avg / worst quote | Idle K | Idle while a line waited | … a queued line | Food wait |
|---|---|---|---|---|---|---|---|---|
| +2 | **2 → 22** (`P_B` 25) | **22 → 42** (fish waits 2 ≤ 5; 42 = `P_A − 1`) | 0 | **33** / 43 (BEFORE 51.5 / 60) | **2** (19) | **2** (19) | 0 (17) | **2** (1) |
| +10 | 39 → 59 | 19 → 39 | 0 | 47.5 / 52 (=) | 19 | 19 | 9 | 1 |
| +15 | 39 → 59 | 19 → 39 | 0 | 45 / 47 (=) | 19 | 19 | 4 | 1 |
| +17 | 39 → 59 | 19 → 39 (frozen) | 0 | 44 / 45 (=) | 19 | 19 | 2 | 1 |
| +19 | 39 → 59 | 19 → 39 | 0 | 43 / 43 (=) | 19 | 19 | 0 | 1 |

At +10 / +15 the push would make the fish wait 10 / 15 > 5 and pass `P_A − 1`; at +17 A's karahi is also frozen. (OQ-18 "wider early pull" would give B at +10 ready 52.)

**S2 — two Karahi slots, Z busy to +20**

| B at | B fires → done | A karahi | Broken | Avg / worst quote | Idle K (total) | Idle while a line waited | … a queued line | Food wait |
|---|---|---|---|---|---|---|---|---|
| +2 | **2 → 22** | 20 → 40 (keep spent) | 0 | **33** / 43 (42) | 20 (=) | **2** (19) | **0** (17) | **0** (1) |
| +10 | **10 → 30** | 20 → 40 | 0 | **33** / 43 (38) | 20 | **10** (19) | **0** (9) | **0** (1) |
| +15 | **15 → 35** | 20 → 40 | 0 | **33** / 43 (35.5) | 20 | **15** (19) | **0** (4) | **0** (1) |
| +17 | 20 → 40 | 19 → 39 (frozen) | 0 | 34.5 / 43 (=) | 20 | 19 | 2 | 1 |
| +19 | 20 → 40 | 19 → 39 (frozen) | 0 | 33.5 / 43 (=) | 20 | 19 | 0 | 1 |

**S4 — one Karahi slot; X 0 → 20; S fish 30 + karahi 20 at +1; Q karahi at +2**

| Case | S fish | S karahi | Q | Broken | Avg / worst quote | Idle | Food wait |
|---|---|---|---|---|---|---|---|
| 4a X on time | **10 → 40** (BEFORE 1 → 31) | 20 → 40 | 40 → 60 | 0 | 42 / 61 (=) | 0 | **0** (9) |
| 4b X done 15 | **10 → 40** | **15 → 35** (early pull, waits 5 ≤ 8) | 35 → 55 (=) | 0 | 42 / 61 (=) | 0 | **5** (4) |

**What this says about the gates (S5a):**

| Gate | Expectation | Basis |
|---|---|---|
| Broken 5a ≤ 0 | **At risk** (OQ-21) | Backfills leave some groups 1 min of padding; 5a overruns +3 on every 8th line. Not computable by hand; the prototype measures it. |
| Broken 5b ≤ 3 | Probably met, not certain | Same risk, against a looser gate. |
| Average quote ≤ 30 | **Not reachable** (OQ-16) | The rush asks for 415 Karahi cook-minutes on 3 units and 308 Handi minutes on 2, arriving over 91.5 min (≈ 1.5× and 1.7× capacity). An idealised kitchen with no sync, no padding and every unit busy whenever work waits gives an average real wait (ready − placed) of **37.8 min** in arrival order — exactly today's 37.8 — and **36.3** at best (smallest order first; shortest line first 40.4, longest first 43.5). A quote cannot be below the real wait without breaking promises, so the switch can at best take the average quote from 42 to about **38–40** (it removes part of today's 4.3-min average gap between `P` and the real ready, worst 8.5). Gains in S1 / S2 (51.5 → 33, 42 → 33) come from capacity that is idle; the rush has little. |
| Queued-only idle < 23.3 | **Plausible** | BEFORE: BBQ 5, Handi 5, Tandoor 13.3 with a queued line waiting; R2 lets queued lines into those gaps. The Tandoor part depends on OQ-17. |
| Food wait ≤ 100 | **Plausible, tight** | BEFORE 202; the five largest (O21 38, O13 29, O35 18.5, O31 18, O06 17 = 120.5) come from EF-1's early fires (R3 removes them) and D36 packing (R4 caps O06 at 8). That leaves ≈ 80–90, before the waits R2 and early pull add back (each ≤ the dish's hold). Estimate 80–110. |

So before the build lane starts, the owner rules on OQ-16 (the quote gate) and OQ-21 (overrun risk), and build step 0 measures the rest.

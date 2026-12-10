# 03d Smart Kitchen Priority — Spec v1.0 (DRAFT, pending hostile review + owner)

> **Status: v1.0 DRAFT** (lane `lane-05/priority-spec`, 2026-12-10). Written from the owner-approved model of 2026-12-10 (the seven rules quoted in §3.0) and the BEFORE report `docs/reviews/03a-priority-sim.md` (branch `lane-05/engine-priority` @ `ca385648`, tests `packages/engine/test/priority-before.test.ts`, driver `priority-before-kit.ts`). Base: `module-02b-tk` with **03a v1.2.20**, 01a v2.16, 01b v1.18, 01c v1.7, 02b v1.0.54, 03b v1.0.33, Foundation v1.18. Docs only; nothing is built. Anything the model does not decide is an **OPEN QUESTION** for the owner (§12.3); this spec does not decide it. Where a rule depends on an open question, its acceptance criteria give one expected result per option.

## §1. Header

| | |
|---|---|
| Module | 03d Smart Kitchen Priority: a per-branch **Pro** switch that changes how `@pos/engine` (03a) places and fires waiting lines |
| Version | **v1.0 DRAFT** |
| Depends on | 03a v1.2.20 (engine, `isQueued`, EF-1, FB-1, FB-2, STAB-7); 01a v2.16 (stations, categories, `branch_engine_settings`, config snapshot V4); 01b v1.18 (§6.10 branch settings wire); 01c v1.7 (§4.3 `ItemAdded` contract); 02b v1.0.54 (writes `ItemAdded`); 03b v1.0.33 (Pass) |
| Inherits | Shared Standards from Foundation v1.18 §6, not redefined |
| Stories | Owner model "Smart kitchen priority" (2026-12-10), kitchen stories K0–K11 below; E4 "Hold-and-fire dispatch" (P1) as the base it changes |
| Rigor | T2 (CLAUDE.md). Real concurrency is unchanged (one writer, pure engine); the new risk is a scheduling bug that breaks a promise today's engine keeps, so the property tests of §10.3 are the main guard |

**In scope:** the switch and what it changes when ON (R1–R6 and their settings); the per-station order-type weight; the hold time per dish; the Pass's one-line "why this first"; what is recorded; the switch turned on or off mid-day; the release gate (R7) and the tests.

**Out of scope (v1.0):** per-cook attribution at KDS screens ("who's on this station" at shift start); learned cook times (E4 P2); any change to the engine when the switch is OFF; reports that read the new data (07); how a branch gets the Pro plan (no plan / entitlement concept exists in any spec; OQ-1).

**Global product rule (owner).** Every rule reads a station's **kind and settings** (`station_type` slot / batch, `policy`, capacity, `completion_mode`, `is_counter`, the new weights) and an item's settings (serve mode, cook time, hold time). No rule reads a station's, category's or item's **name**. "Tandoor", "Karahi", "naan" in this spec are examples only.

---

## §2. Existing architecture that must not change

1. **OFF = 03a exactly.** With the switch OFF (the default), and on a hub whose snapshot has no switch key, every placement, fire, event and number is the one 03a v1.2.20 produces. The BEFORE tests (`priority-before.test.ts`) and every existing 03a test pass unchanged with the switch OFF.
2. **Pure engine, events only** (03a §2.1, D44, D45). The switch is read from `state.config` (set by the `EngineConfigApplied` fold), never from a clock or a host flag, so a replay rebuilds the same state whatever the switch was when the hub booted.
3. **A promise shown never moves** (03a P-2, D13). `T` and `P` are written into `OrderPlaced` and never recomputed. This spec changes how a **new** order's `T` is found, never an existing one.
4. **The promise padding is never given away** (owner, 2026-12-10; 03a D6, first half). Every rule here works to the kitchen target `T`; the padding `P − T` stays for real-world overruns. FB-1 (a shift may use the padding, capped at `P`) is unchanged.
5. **No booking exceeds capacity** (03a test 97). **No re-plan writes an event** (D13). **The freeze window holds** (D15: only boost and a capacity change move a frozen line).
6. **Real times stay the truth** (03a EF-2). `ItemStarted.started_at`, `ItemDone.done_at`, `source`, `actor_id`, `device_id` are what happened; this spec never infers or invents a Start or a Done.
7. **Manual overrides win and are recorded:** boost (`OrderBoosted`, §3.9), Give me more (`FireDispatched { reason: 'pulled' }`), the Pass's Start now (03b KQ18-4), expedite. Unchanged.
8. **One writer, one tick loop, one reducer** (03a §2.2, §2.3, §2.6). No new tick.

---

## §3. Domain rules

### 3.0 The model (owner, 2026-12-10) and words

The seven owner rules, as approved (quoted, numbering kept):

1. *Scheduled vs queued:* SCHEDULED lines (finish together with other lines, or timed to a promise) fire at their planned time; QUEUED lines (`isQueued`: waiting only for capacity) fire as soon as capacity frees.
2. *Backfilling:* a new line may take a slot now if it finishes before the next reserved booking on that slot, or delays that booking by no more than its partner's hold time, and never past that booking's kitchen target T. The 3-min promise padding is NOT given away (03a D6 stays).
3. *A dish never fires early while its finish-together partner can't start* (its station full / blocked): fire it when the partner can actually start.
4. *Two dishes of one order on the same station cook in parallel* when slots are free, not back to back.
5. *Freed capacity goes by least slack to the promise first;* then a per-station order-type weight reorders only among lines whose promises all stay safe; once a line's slack nears zero it goes first whatever its type, so no order type starves. Manual Start now / boost overrides and is recorded.
6. *Hold time per dish:* a new item setting (minutes a finished dish can wait for its partner without losing quality). Defaults by category, owner-editable.
7. *Success on the simulated Friday rush* is the release gate for the switch.

**Words** (03a §3.2 unless new):

| Word | Meaning |
|---|---|
| Line, group, `T`, `P`, `d(L)`, keep, freeze, hidden / frozen / fired / cooking | As 03a §3.2–§3.4 |
| **Booking** | the planned interval of a hidden line (slot station) or a hidden load (batch station) |
| **Partner** of a line L | another open line of L's sync group (03a group; an immediate line has none) |
| **Land** `land(L)` | `fire + prep + cook + carry` (planned), or the real Done + carry once done |
| **Hold time** `h(L)` | NEW (R6): how long L, once finished, may wait for its partners without losing quality |
| **Partner wait** of a line p | `group land − land(p)`: how long p's finished dish waits for the group |
| **Promise slack** `σP(L, t)` | `P(g) − (group land if L is fired at t)`, the group's other lines at their planned or real land |
| **Hold slack** `σH(L, t)` | `min over the partners p of L that are cooking or done of (h(p) − (land(L fired at t) − land(p)))`; `+∞` when none is cooking or done |
| **Slack** `σ(L, t)` | `min(σP, σH)` (OQ-6 confirms adding the hold term) |
| **Near zero** | `σ(L, t) ≤ ε`; ε is **OQ-5** |
| **Station weight** `ws(S, type)` | NEW (§3.7): the order-type weight on station S |
| **Smart station** | a station whose `policy` is `waada_guard` on a branch with the switch ON (EDF and FIFO: OQ-9) |

### 3.1 The switch (S-1 – S-4)

**Story K0.** *An owner of a busy restaurant has heard that the kitchen screens can "think harder" about who goes next. They want to try it on one branch on a Friday, see whether food comes out sooner and hotter, and switch it back off if the cooks complain, without anyone losing an order or a promise.*

- **S-1** One per-branch setting **"Smart kitchen priority"**, `branch_engine_settings.smart_priority BOOLEAN NOT NULL DEFAULT false` (§5.1), written by the owner through 01b §6.10 like `returns_boost` (an unchanged value writes no audit row and no bump, 01b S26), delivered as the optional snapshot key `engine_settings.smart_priority` (absent = `false`, R29), and folded into `state.config.smart_priority` by `EngineConfigApplied` (03a §3.11).
- **S-2** It is a **Pro** feature. How a branch is entitled to it (plan, licence, who sets it, what the owner sees without it) is **OQ-1**. Until OQ-1 is answered the build ships the setting hidden behind the release gate (R7): the owner app shows it only when the gate has passed for the build.
- **S-3** OFF: §2.1. ON: R1–R6 apply on every smart station; every other rule of 03a stays as §3.10 lists.
- **S-4** The switch never changes a recorded fact: `OrderPlaced.T / P`, `FireDispatched`, `ItemStarted`, `ItemDone` already written stay as written (§3.11 for mid-day changes).

**AC-S.1** Given a branch whose snapshot has no `smart_priority` key, when the BEFORE scenarios S1–S5 run, then every number and every fire / done time equals the BEFORE table (`priority-before.test.ts` unchanged).
**AC-S.2** Given the same seeded rush day with `smart_priority` absent and with `false`, then the two event streams are identical, byte for byte after the envelope ids.
**AC-S.3** Given the owner sets the switch to the value it already has, then no audit row, no `config_version` bump and no `EngineConfigApplied` follow.

### 3.2 R1 — Scheduled vs queued (the base, restated)

**Story K1.** *A table orders a fish (40 min) and a karahi (20 min) "to come together". The karahi should not go on at the start: it would sit for 20 minutes. A takeaway that orders only a karahi is different: nothing is waiting for it except a free slot, so it should go on the moment one frees.*

**Rule.** 03a v1.2.20 EF-1 is the base: a waiting line is **queued** at t when it is late only because of its station's queue (`isQueued`), else **scheduled** (held round, awaiting / unplaced order, pickup hold, or a partner that needs longer). A scheduled line fires at its planned fire; a queued line is a candidate for freed capacity at any now. With the switch ON one thing changes (R3): a partner's land is read from **when it can actually start**, not as if it could fire now. A queued line's turn among other candidates is R5's.

**AC-1.1** Given a karahi-only takeaway Q waiting behind a busy single slot, when the slot frees, then Q fires at that instant (`FireDispatched.why.rule = 'queued'` or a rule of R5), not at its planned fire.
**AC-1.2** Given the fish + karahi table with the karahi planned at 20, when nothing frees, then the karahi fires at its planned fire (±0), `why.rule = 'planned'`.
**AC-1.3** Given a pickup order held to its pickup (03a §3.5.8), then its lines are scheduled and none fires before its planned fire because a slot freed.

### 3.3 R2 — Backfilling (B-1 – B-6)

**Story K2.** *The single karahi pan of a small kitchen sits empty for 19 minutes because a table's karahi is booked to start later, timed to its 40-minute fish. A walk-in orders a karahi. The cook says: "I can do his now and still start the table's on time — or one minute late, the fish can wait one minute." The screen should let him.*

**Rule.** With the switch ON, a line X (a new order's line at placement, or a waiting line at a tick) may take a unit now (slot station) or the station now (batch station) when either:

- **B-1 (gap)** X finishes (its whole cook interval from now) before the next booking that unit holds; or
- **B-2 (bounded delay)** every booking `b` that X's interval overlaps can be moved later by `Δb` so that all of these hold:
  - (a) `b` is **hidden**: not frozen, fired or cooking (D15 unchanged; a frozen line is never moved by a backfill);
  - (b) **never past T:** `b`'s group still lands by its own `T` (every line of the group, moved ones included, lands ≤ `T(g)`), so a backfill never spends the promise padding (§2.4);
  - (c) **within the partners' hold:** after the move, every partner `p` of `b` waits no longer than its hold time: `group land' − land(p) ≤ h(p)`;
  - (d) capacity is never exceeded, every other booking the move pushes in turn passes (a)–(c) too, and none is a priority line (03a §3.5.7) or a boosted line.
- **B-3** The **keep cushion** of an older line (`min_slack_keep_ms`, 03a D6 second half: "the last keep of an older line is never given to a newer order"): whether B-2 may spend it is **OQ-2**. Option A: keep stays protected (B-2's (b) reads `d(b) − keep`). Option B: keep may be spent within (b) and (c). Pass 1's placement at `d − keep` itself stays either way (owner, 10 Dec 2026, golden 29).
- **B-4** A backfill at **placement** (`planOrder`, pass 2) is a re-plan: it writes no event for the moved bookings (D13); the moved bookings keep their `T`, `P` and deadline. A backfill at a **tick** fires X with `FireDispatched { reason: 'early_fill', why: { rule: 'backfill', displaced: [{ order_item_id, by_ms }] } }` (§3.9) and moves the displaced bookings in the same fold, as a re-plan of that station.
- **B-5** Which line takes the freed unit when several could backfill is R5's order. A backfill is tried only for lines that are queued (R1) or new; a scheduled line is not fired early by R2 (pulling a scheduled line early within its own hold time is **OQ-4**).
- **B-6** On a batch station a "booking" is a whole load; moving it moves all its members, so (b) and (c) are checked for every member's group.

**AC-2.1 (gap)** Given one slot with a booking at 30 and a queued 10-min line X at 5, then X fires at 5 and the booking stays at 30.
**AC-2.2 (never past T)** Given BEFORE scenario 1 (one Karahi slot; A: fish 40 + karahi 20 together, `T_A = 40`; B: karahi 20 at +2 … +19), then B is **not** backfilled at any arrival (B 2 → 22 would move A's karahi to 22 → 42, past `T_A` 40): B fires at 39, done 59, as BEFORE. (This pins the owner's "never past T". The review's estimate "B ready ~22" assumed spending A's padding, which the model forbids.)
**AC-2.3 (bounded delay)** Given BEFORE scenario 2 (two Karahi slots, Z busy to +20; A's karahi booked 19 → 39 by the keep cushion; B at +2, +10, +15, +17, +19), then:
- *OQ-2 option A (keep protected):* B fires at 20, done 40, as BEFORE.
- *OQ-2 option B (keep spendable):* A's karahi moves 19 → 20 (done 40 = `T_A`, delay 1 min ≤ the fish's hold 5), and B fires on arrival: done 22 / 30 / 35 / 37 / 39. A is not late; partner wait of A's fish 0.
**AC-2.4 (frozen)** Given a booking within `freeze_ms` of its fire, then no backfill moves it, whatever the gain.
**AC-2.5 (hold)** Given a booking whose partner is cooking with `h = 2 min` and would wait 3 min after the move, then that backfill is refused.
**AC-2.6 (no event at placement)** Given a submit whose placement backfills, then the batch holds no event for the moved bookings, and a replay of the log reproduces their new fires.

### 3.4 R3 — Never early while the partner can't start (P-1 – P-3)

**Story K3.** *A table orders a karahi and a handi together. The handi station is full for half an hour. Today the screen puts the karahi on straight away "because the handi could land sooner" — and the karahi then sits on the pass for 33 minutes going cold (simulated rush, order O21). The cook wants the karahi to go on when the handi can actually start, so they come out together.*

**Rule.** With the switch ON:

- **P-1** In `isQueued` (03a EF-1, scheduled reason "a slower partner"), a not-yet-fired partner `p`'s land from `t` is `earliestStart(p, t) + prep + cook + carry`, where `earliestStart` is the earliest fit of `p` on its station (or its best allowed station, 03a §3.5.5) **against the fixed lines and every booking ahead of p in that station's queue** — not `t`. A cooking partner's land is its live end (unchanged).
- **P-2** So a line whose partner cannot start is **scheduled**, and it fires when `its own land if fired now ≥ the partner's real earliest land − h(L)`, i.e. at most its own hold time early. Whether that early window is `h(L)` or today's `max_early_ms(L)` is **OQ-3**.
- **P-3** When the partner's station frees earlier than planned (a Done, a void), the line's fire moves earlier by the same rule at the next pass (03a FB-2 pulls the partner; this rule follows it).

**AC-3.1** Given BEFORE scenario 4a (one Karahi slot; X karahi 0 → 20; S at +1: fish 30 + karahi 20 together; Q karahi at +2), then S's fish fires at **10** (not 1), done 40; S's karahi 20 → 40; food wait 0 (BEFORE 9).
**AC-3.2** Given scenario 4b (X done 5 min early, at 15), then S's fish still fires at 10 (its partner could not start before 15 at the time); food wait ≤ 5 min (BEFORE 4 with the fish at 1); S's karahi and Q follow OQ-4: option "no early pull": karahi 20 → 40, Q 40 → 60, food wait 0; option "early pull within hold": karahi 15 → 35 (waits 5 ≤ its hold), Q 35 → 55, food wait 5.
**AC-3.3** Given the rush (S5a), then no sync line is fired while its partner's real earliest land is later than its own land + its hold time (property P-8, §10.3).

### 3.5 R4 — Same station, same order: in parallel (L-1 – L-3)

**Story K4.** *A family orders two handis. The handi station has two burners and both are free from minute 21. Today the screen cooks one handi after the other "because another order's booking is in the way", so the first handi waits 17 minutes for the second (O06). The cook would rather start both together when two burners are free.*

**Rule.** With the switch ON, in the hold-and-fire loop (F §4.7, 03a §3.5.1 step 4) and in pass 1:

- **L-1** Lines of one group on one station are placed **in parallel** (each ending at `T − carry`) at the earliest candidate `T` where the units for all of them are free together.
- **L-2** F §4.7 D36 packing ("intra-order collisions": the longer line ends where its sibling starts) is used only when the packed sibling's partner wait is within its hold time (`≤ h`).
- **L-3** Whether, when neither fits, the loop advances `T` (a later quote, no food wait) or packs anyway (today's quote, food wait over the hold) is **OQ-7**.

**AC-4.1** Given an order with two 18-min handis on a 2-unit station free from 21 and another order's booking at 38 → 56 on one unit, then both handis cook in parallel (e.g. 21 → 39 or wherever the loop puts both together), partner wait 0; BEFORE packed them 21 → 38 and 38 → 56 (17 min wait).
**AC-4.2** Given two lines that can only be packed, with a packing wait of 3 min and `h = 5`, then they are packed as today (D36).
**AC-4.3** Given the rush (S5a), order O06: food wait ≤ the hold time of its first-finished handi.

### 3.6 R5 — Who gets a freed slot (Q-1 – Q-7)

**Story K5.** *The tandoor frees. Waiting: a takeaway whose customer is due in 25 minutes, a dine-in round for a table that is already eating, and a takeaway whose promise is in 4 minutes. The cook should do the 4-minute one first. Between the other two, this kitchen wants the dine-in table's naan first — the takeaway can wait without anyone noticing. But a takeaway must never wait forever behind a stream of tables.*

**Rule.** At each tick, for each smart station with a free unit (slot) or free station (batch), the candidates are the queued lines (R1, with R3's test), the lines eligible today by `d − max_early_ms` (03a §3.6.1 item 2), and the backfill candidates (R2). They are taken in this order, one per free unit (batch: one load, with its pull-ins):

- **Q-1 Overrides first.** Boost, Give me more, the Pass's Start now and expedite act as today (§2.7); they are not candidates, they happen.
- **Q-2 Priority lines** (03a §3.5.7, max delay crossed), in the PR-4 order. (They are late against `T`; their slack is the least anyway.)
- **Q-3 Near zero.** Every candidate with `σ ≤ ε`, by `σ` ascending, then arrival, then `order_item_id`, whatever its order type.
- **Q-4 Least slack, then weight among the safe.** Among the rest, let `y` be the candidate with the least `σ`. A candidate `x` with a higher station weight (§3.7) may go before `y` only if, taking `x` now and then the rest in least-slack order, **every** candidate still lands by its `P` and by its hold bounds (its `σ` stays ≥ 0). Among the safe choices: highest `ws(S, order_type) × weight_pct(item) / 100`, then least `σ`, then arrival, then `order_item_id`.
- **Q-5 Batch.** On a batch station the unit is a load (03a BQ-1, BQ-2); Q-3 and Q-4 rank loads by their binding member (least `σ`), and the station weight now reorders loads among safe ones. This **replaces** BQ-2's "weights order nothing" on smart stations; the freshness join, `max_early_ms` cap and pull-in order (03a §3.6.1 item 1) are unchanged.
- **Q-6 No starvation.** A line whose `σ` reaches ε is taken by Q-3 at the next free unit, before any weight decision (property P-2).
- **Q-7 Recorded.** Every fire states which step chose it (`FireDispatched.why`, §3.9).

**AC-5.1 (least slack)** Given BEFORE 3c (five takeaways vs one dine-in round on an 8-naan Tandoor), then the fire order is as BEFORE (TA1 0; TA2 + TA3 5; D 10; TA4 + TA5 15): putting D ahead at 5 would make TA2 and TA3 ready 15 > `P` 13. No promise breaks for a weight.
**AC-5.2 (weight among the safe)** Given a busy Tandoor with dine-in weight 200 and takeaway 100 on that station, a takeaway round (σ 20 min) and a dine-in round (σ 12 min, arrived later), both safe either way, when the station frees, then the dine-in round fires first, `why.rule = 'order_type'`.
**AC-5.3 (weight cannot starve)** Given the same station and a stream of dine-in rounds arriving every 2 min, and one takeaway, then the takeaway fires no later than the first free station after its `σ` reaches ε, and its order is ready by its `P`.
**AC-5.4 (priority first)** Given a priority line (03a PR-*) and a near-zero line on the same station, then the priority line fires first.
**AC-5.5 (override)** Given a line boosted by a manager while another has σ = 0, then the boost wins and `OrderBoosted` records the actor; the σ = 0 line follows at the next free unit.

### 3.7 Per-station order-type weight (W-1 – W-5)

**Story K6.** *In this restaurant the tandoor serves tables first because a table's bread must be hot when it lands, while takeaway bread is packed anyway. On the grill it is the other way round: takeaways are first because the riders are waiting at the door. The owner wants to say this per station, not for the whole branch.*

- **W-1 Where.** Cloud `stations` gains `weight_dine_in_pct`, `weight_takeaway_pct`, `weight_delivery_pct`, `weight_parking_pct`, each `INT NULL CHECK (BETWEEN 10 AND 1000)` (the 03a §3.5.2 range); `NULL` = "same as the branch" (`branch_engine_settings.weight_<type>_pct`). Branch-level data (01a S8: bumps the edited branch). Snapshot `stations[]` gains the optional key `weights: { dine_in?, takeaway?, delivery?, parking? }` (absent = all branch, R29). The follow-up / expedite weight stays branch-wide.
- **W-2 Read.** Only by R5 (Q-4, Q-5) on smart stations. With the switch OFF it is stored and delivered but never read.
- **W-3 Defaults.** What a new and an existing station start with (all "same as branch"? a neutral 100 for every type? a suggestion by station kind, e.g. batch: dine-in above takeaway?) is **OQ-8**. Note: today's branch defaults are dine-in 100 / takeaway 200 (03a §4.5 A-12), the opposite of the owner's Tandoor example, so "same as branch" would put takeaways first on every station.
- **W-4 UI (owner app, `#/stations`, the station form).** A section **"Who goes first when this station frees up"**, shown only when the branch's switch is ON (and the branch is entitled, OQ-1): one row per order type the branch uses, each a select **Same as branch (n %)** / **Higher** / **Normal** / **Lower** — or a number field like the branch weights; which of the two is **OQ-8b**. A help line: "Only decides between orders that will all still be on time. An order close to its promise always goes first." English and Urdu (01a S49).
- **W-5 Validation.** Out of range → `400 VALIDATION_FAILED` as the branch weights (no new code).

**AC-W.1** Given a station with no weights set, then the snapshot omits `weights` (or sends `{}`), and R5 reads the branch weights.
**AC-W.2** Given the owner sets Tandoor dine-in 200, takeaway 100, then the edited branch's `config_version` bumps once and the hub's next `EngineConfigApplied` carries them; the Karahi station still reads the branch weights.
**AC-W.3** Given the switch OFF, then changing a station weight changes no fire (AC-S.1 holds with weights set).

### 3.8 R6 — Hold time per dish (H-1 – H-6)

**Story K7.** *Naan goes leathery in three minutes; a karahi is happy for eight; daal and nihari can sit ten. A fish fry is good for five. The kitchen wants the screen to know this, so it never parks a naan for long, but does not panic about a daal.*

- **H-1 Meaning.** `hold_ms`: how long a finished dish may wait for its partners without losing quality. Read by R2 (B-2 c), R3 (P-2, with OQ-3), R4 (L-2) and the hold slack `σH`. Never a promise, never a cook time.
- **H-2 Where it lives.** Tenant-level menu data in the cloud (01a S8: a write bumps every branch of the tenant):
  - `categories.hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000)`: the category default;
  - `menu_items.hold_ms INT NULL CHECK (same)`: the item's own value; `NULL` = the category's.
  - The snapshot item carries the **effective** value `hold_ms: number | null` (item ?? category), optional key (absent = `null`, R29), built in the existing items statement (+0 queries: a join already exists for the category or the column is read from `categories` in the same statement; the build confirms the count, 01a §6.1 bound).
  - 02b copies it onto `ItemAdded.hold_ms` at order time (a D25 copy, like `max_delay_ms`): a menu change never alters an open line.
  - The engine reads `EngineLine.hold_ms`; `null` = **OQ-10** (what a line with no hold time means: 0, today's `max_early_ms`, or a branch default).
- **H-3 Defaults by category (owner list).** naan / roti 3 · BBQ / tikka 5 · fish 5 · karahi / handi 8 · daal / nihari / paye 10 · chai / drinks 2 (minutes). Because categories are the owner's own names in any language and the product is global, the defaults are **presets the owner picks per category**, never matched by name: the category form offers "Hold time" with chips **Bread 3 · Grill 5 · Fried / fish 5 · Curry 8 · Slow-cooked 10 · Drinks 2 · Custom** and a minutes field; the onboarding menu import may suggest one per category for the owner to confirm. Which preset set ships, and whether existing categories are pre-filled for the pilot tenant, is **OQ-10b**.
- **H-4 Item override.** The item form's Kitchen section shows "Hold time: from category (n min)" with an override field (minutes, stored as ms, 01a §8 rule).
- **H-5 Migration.** One cloud migration `NNNN_kitchen_priority.sql` (number at merge, README "Migration numbers"; next free today is 0030): adds `branch_engine_settings.smart_priority`, the four `stations.weight_*_pct`, `categories.hold_ms`, `menu_items.hold_ms`, all nullable or with defaults (R29 additive, no backfill), and ends with the release bump `UPDATE branches SET config_version = config_version + 1;` (0017 pattern). **No hub migration:** the hub reads the snapshot in memory (`branchConfig()`); the new event fields are optional JSON payload fields. Wire schemas: `BranchEngineSettings` (01b §6.10), station bodies (01a §6.9), category and item bodies (01a §6.13, §6.15), the snapshot V4 keys, `ItemAdded` v1 (additive optional `hold_ms`, no upcaster: absent = `null`).
- **H-6 Engine state.** `EngineLine.hold_ms: number | null`, `state.config.smart_priority: boolean`, `state.config.station_weights`: `ENGINE_STATE_VERSION` 6 → **7** (a v6 snapshot is skipped and the log replayed, 03a §3.12, as every earlier bump).

**AC-H.1** Given a category with hold 8 and an item with none, then the snapshot item has `hold_ms: 480000` and a new `ItemAdded` copies it.
**AC-H.2** Given the owner changes the category to 5 while an order is open, then the open line keeps 8 (D25) and the next order gets 5.
**AC-H.3** Given an old hub event without `hold_ms`, then it folds with `hold_ms = null` and replays to the same state.

### 3.9 What is recorded (RC-1 – RC-5)

**Story K8.** *Next month the owner wants to see whether the switch helped: were tables served sooner, did food wait less, who started things late, and how often the screen jumped a takeaway ahead. The report must show what really happened, not what the screen guessed.*

- **RC-1 The truth stays the truth.** Real Start / Done times and their actor (`ItemStarted` / `ItemDone`, `source`, `actor_id`, `device_id`, 03a EF-2) are unchanged and are the only source for "when food was ready" and "who". No Start or Done is inferred beyond today's `single_tap` / `auto_done` (03a §3.6.1 item 3).
- **RC-2 Why a line fired.** `FireDispatched` gains an **optional** `why` (additive, no upcaster; written only with the switch ON):
  `why: { rule: 'planned' | 'queued' | 'backfill' | 'near_zero' | 'least_slack' | 'order_type' | 'partner_ready' | 'priority', slack_ms: number | null, partner_order_item_id: string | null, displaced: { order_item_id: string, by_ms: number }[] }`.
  It is computed at the fire from the state (inputs that are themselves recorded events), never typed by a person. Manual fires keep their existing records (`reason: 'pulled'` + the command's actor; `OrderBoosted`).
- **RC-3 Placement moves** (B-4, R4 at submit) write no event (D13); a report derives them from the `OrderPlaced` targets and the `FireDispatched` times.
- **RC-4 The switch itself.** The owner's change is the 01b settings audit row (cloud) and `EngineConfigApplied` on the hub (with `config_version`), so every fire can be tied to the switch value in force.
- **RC-5 Available to a later report (07, not built here):** per order: placed, quote (`P − placed`), real ready (last Done), late vs `P`; per group: food wait from real Done times; per fire: `why.rule`, displaced minutes; per override: actor. Per-cook attribution at KDS screens is future (§1).

**AC-RC.1** Given the switch ON and a backfill at a tick, then `FireDispatched.why = { rule: 'backfill', displaced: [...] }` and the displaced lines' new fires match `by_ms`.
**AC-RC.2** Given the switch OFF, then no `FireDispatched` carries `why` (AC-S.2).
**AC-RC.3** Given a partner fired but never started, then nothing records a Start for it, and the Pass line (§3.10a) says "fired n min ago", not "cooking".

### 3.10 Interaction with existing settings (when the switch is ON)

| Setting / rule (03a unless noted) | ON | Notes |
|---|---|---|
| Promise padding `promise_padding_*_ms`, station `promise_padding_ms` (D6, first half) | **Keep** | Never given away (owner). Every bound reads `T`. |
| Keep margin `min_slack_keep_ms` (D6, second half) | **OQ-2** | Pass 1 still places older lines at `d − keep` either way. |
| Freeze `freeze_ms` (D15) | **Keep** | A backfill never moves a frozen line; boost and capacity changes stay the only exceptions. |
| Max delay / priority (STAB-7, PR-1 – PR-9) | **Keep** | Priority lines first (Q-2), as today. |
| Branch weights `weight_*_pct` | **Keep** as the fallback of station weights (W-1); **keep** in §3.5.6 overload; **replaced** in the freed-capacity order by R5 | Follow-up / expedite weight stays branch-wide. |
| Item `weight_pct` | **Keep** | Multiplies the station weight (Q-4). |
| Boost (§3.9), Give me more, Start now (03b KQ18-4), expedite | **Keep** | Override R5 and are recorded (§2.7). |
| Early fill EF-1 (`fillCandidates`, `fillOrder`, A1 fit rule) | **Replace** on smart stations | Candidates and order by R1, R3, R5; A1 ("fits beside every planned booking") is replaced by R2's bounds. |
| `isQueued` | **Keep, with R3's partner test** | OFF: unchanged. |
| `max_early_ms` (item) | **OQ-3** | Placement window of a sync line; with hold times it may be replaced by `h(L)`. |
| `freshness_window_ms` (batch join) | **Keep** | Its per-line cap follows OQ-3. |
| D36 packing (F §4.7) | **Replace** by R4 (L-2, OQ-7) | Foundation note row, §4.4. |
| FB-1 (promise cap on shifts), FB-2 (freed station pulls back), cascade D42 | **Keep** | |
| Overload §3.5.6, `max_late_ms` | **Keep** | Disturbance case; R2 never creates a late set by itself (B-2 b). |
| Policies | Waada Guard: ON rules. **EDF, FIFO: OQ-9** (this draft leaves them unchanged). | |
| Routing, alternates, `reserve_units` (§3.5.5) | **Keep** | A backfill may use an allowed alternate under AD-17 R3. |
| Pickup orders (§3.5.8) | **Keep** | Held lines are scheduled (R1); B-2 may delay one only within its own `T_L`. |
| `completion_mode`, `is_counter`, EF-2 notices | **Keep** | |
| Slip (§3.8, L-1 – L-9), `returns_boost` | **Keep** | |

### 3.10a The Pass's "why this first" (Y-1 – Y-4)

**Story K9.** *The expediter sees the tandoor making a table's naan before an older takeaway and frowns. One short line under the card should say why: "T3's fish has been cooking 18 min." Then nobody argues with the screen.*

- **Y-1** With the switch ON, a Pass card (03b) whose line was fired by a rule other than `planned` shows **one line**, from `FireDispatched.why` (never recomputed on the screen):

  | `why.rule` | English (Urdu in the same keys, S49) |
  |---|---|
  | `partner_ready` / hold slack decided | "{table}'s {partner} has been cooking {n} min" — or "… was ready {n} min ago" (done), "… fired {n} min ago" (fired, not started; RC-1) |
  | `near_zero` / `least_slack` | "{table} is due in {n} min" |
  | `order_type` | "{order_type} first on {station}" |
  | `backfill` | "Fits before {table}'s {item}" |
  | `queued` | "Was waiting for a free {station}" |
  | `priority` | as today (03a PR-*, 03b priority mark) |
  | boost / Start now | as today ("Boosted", the actor's name where 03b shows it) |

- **Y-2** `{n}` is whole minutes from recorded times (`started_at`, `done_at`, the fire) at render; nothing is guessed.
- **Y-3** One line, truncated, never pushes the card's layout (03b DN rules). Station KDS screens: **OQ-11** (Pass only in this draft).
- **Y-4** OFF: no line (03b unchanged).

**AC-Y.1** Given a backfill fire on the Tandoor before T5's karahi booking, then the Pass card reads "Fits before T5's Karahi".
**AC-Y.2** Given a fish started 18 min ago (real `started_at`) whose karahi partner was chosen by hold slack, then the card reads "T3's Fish has been cooking 18 min".

### 3.10b Promises and quotes when the switch is ON (QP-1 – QP-4)

- **QP-1** A new order's `T` is found by the same placement (03a §3.5.1 steps 2–4) with R2 (backfill into older bookings within their bounds) and R4 (parallel siblings): it can be **earlier** than today's (more capacity is usable now) and, under OQ-7's "advance T" option, sometimes **later** (no packing over the hold).
- **QP-2** `P = T + padding` exactly as today (§3.5.1 step 5). The submit response, the token, the receipt and the "late against the promise shown" rules (03a L-*) are unchanged.
- **QP-3** Older orders' `T` and `P` never move (§2.3); a backfill keeps every older group by its `T` (B-2 b), so no older promise gets tighter than its padding.
- **QP-4** With the switch OFF the quote is today's (AC-S.1).

### 3.11 Switch turned on or off mid-day (M-1 – M-5)

**Story K10.** *At 8 pm, mid-rush, the owner flips the switch from their phone. Nothing already on a pan should move; no promise already given should change; the next decisions just get smarter. If they flip it back at 9 pm, the same.*

- **M-1** The new value reaches the hub through the normal config sync and is folded by `EngineConfigApplied` (03a §3.11): replay-safe; it applies from that event's `recorded_at`.
- **M-2 Already-planned lines.** Fired, cooking, done and frozen lines are never moved by the switch. Hidden bookings keep their planned fires until the next re-plan or tick of their station (03a §3.11 "take effect from the next re-plan or tick", as policy and keep do); the switch triggers no re-plan by itself and writes no event besides `EngineConfigApplied`.
- **M-3 ON → OFF.** Lines already fired by R2 / R5 stay fired. A booking moved by a backfill is still within its `T` (B-2 b), so today's pass 1 accepts it and FB-2 may pull it back; parallel siblings (R4) stay where they are. Nothing becomes late against `T` because of the switch itself (property P-7).
- **M-4 OFF → ON.** Existing bookings become backfill targets from the next pass, each with its own bounds; `why` starts on the next fire.
- **M-5** A promise shown before the change keeps its value (§2.3).

**AC-M.1** Given a rush day with the switch toggled at random instants, then a replay of the log equals the live state at every event (P-6).
**AC-M.2** Given ON → OFF at t, then no line fired before t changes, and no group whose planned land was ≤ `T` before t is planned past `T` after t.

### 3.12 R7 — Release gate

**Story K11.** *The owner will not sell a switch that breaks promises. On the same simulated Friday rush, it must keep every promise today's engine keeps, quote much shorter waits, use the idle pans, and stop food waiting on the pass.*

The switch is offered (S-2) only when, on the **same harness** as the BEFORE numbers (`priority-before-kit.ts`, same seed 2026, same 36 orders, same early / overrun pattern), with the switch ON:

| Measure (definition: BEFORE report §1) | BEFORE (5a) | Gate |
|---|---|---|
| Promises broken, 5a (+3 min overruns) | 0 | **≤ 0** |
| Promises broken, 5b (+8 min overruns) | 3 | **≤ 3** |
| Average quote `P − placed`, 5a | 42 min | **≤ 30 min** |
| Idle unit-minutes while a line for that station waited, 5a | 200.5 | **≤ 100** |
| Food wait (Σ partner waits), 5a | 202 min | **≤ 100 min** |

plus every property of §10.3 green and AC-S.1 / AC-S.2 green. Whether the quote / idle / food-wait gates also apply to 5b is **OQ-12**. The "idle while a line waited" measure counts **scheduled** lines' planned waits too, and R3 deliberately holds more lines; if the gate turns out to need a different measure (only queued lines, 23.3 BEFORE), that is **OQ-13**, for the owner, not changed by the build. If a gate is missed, the build reports the numbers and the switch is not offered; nothing in the rules is loosened to pass (CLAUDE.md).

---

## §4. Contracts

### 4.1 Consumes

03a: `EngineState`, `applyEvent`, `planOrder`, `getTickIntents`, `isQueued`, `earliestFit` / `latestFit`, FB-1 / FB-2, STAB-7. 01a: snapshot V4 (`engine_settings`, `stations[]`, `items[]`). 02b: `ItemAdded` writer. 03b: Pass card.

### 4.2 Exposes

- `@pos/engine`: the same API; behaviour switched by `state.config.smart_priority`. One new pure helper for tests and the hub: `slackOf(state, line, t)` (§3.0 `σ`). The "why" is computed inside the tick and stored on the event (RC-2); screens read the event.
- Events: `FireDispatched.why?` (RC-2), `ItemAdded.hold_ms?` (H-2). No new event type, command, endpoint or error code.

### 4.3 Requirements carried to other modules

| To | Requirement |
|---|---|
| 07 (Owner View) | The RC-5 report fields; nothing to build now. |
| 05b / tablet | None (the Pass page is hub-served). |

### 4.4 Changes to other specs (R26, R34) — proposed with v1.0, applied by version bump after owner approval

| Row | Spec | Change |
|---|---|---|
| K-1 | **03a v1.2.20 → v1.3.0** | §3.1 new decision D65 "Smart kitchen priority: 03d"; §3.3 `ENGINE_STATE_VERSION` 7, `EngineLine.hold_ms`, `config.smart_priority`, `config.station_weights`; §3.5.1, §3.5.3, §3.6.1 item 2: "with the switch ON, 03d R2–R5" pointers; EF-1 `isQueued` partner test per 03d R3 when ON; §3.11 the three new config keys take effect from the next re-plan or tick; `ItemAdded` schema (03a owns the file) `hold_ms?`; `FireDispatched.why?`; §10 tests per 03d §10. OFF text unchanged. |
| K-2 | **01a v2.16 → next** | Migration `NNNN_kitchen_priority.sql` (H-5); `branch_engine_settings.smart_priority`; `stations.weight_*_pct` (W-1); `categories.hold_ms`, `menu_items.hold_ms` (H-2); snapshot keys (S-1, W-1, H-2); owner pages: Settings → Ordering "Smart kitchen priority" switch (S-1, S-2), `#/stations` weights section (W-4), `#/menu` category and item hold time (H-3, H-4); i18n keys. |
| K-3 | **01b v1.18 → next** | §6.10 `BranchEngineSettings.smart_priority: boolean`, written like `returns_boost`. |
| K-4 | **01c v1.7 → next** | §4.3 `ItemAddedV1.hold_ms: number \| null` (optional; D25 copy of the effective hold). |
| K-5 | **02b v1.0.54 → next** | Copies the snapshot item's `hold_ms` onto `ItemAdded` (as `max_delay_ms`). |
| K-6 | **03b v1.0.33 → next** | The Pass's one-line "why" (Y-1 – Y-4), from `FireDispatched.why`. |
| K-7 | **Foundation v1.18 → v1.19** (owner approval, R34) | §4.7 D36 note: "with Smart kitchen priority ON, 03d R4 places same-station siblings in parallel; packing only within hold time"; D6 note only if OQ-2 picks option B. |
| K-8 | README | Module map row 03d; migration name in "Migration numbers" at merge. |

---

## §5. Data model and migrations

### 5.1 Cloud — `NNNN_kitchen_priority.sql` (forward-only; number at merge)

```sql
ALTER TABLE branch_engine_settings ADD COLUMN smart_priority BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE stations
  ADD COLUMN weight_dine_in_pct  INT NULL CHECK (weight_dine_in_pct  BETWEEN 10 AND 1000),
  ADD COLUMN weight_takeaway_pct INT NULL CHECK (weight_takeaway_pct BETWEEN 10 AND 1000),
  ADD COLUMN weight_delivery_pct INT NULL CHECK (weight_delivery_pct BETWEEN 10 AND 1000),
  ADD COLUMN weight_parking_pct  INT NULL CHECK (weight_parking_pct  BETWEEN 10 AND 1000);
ALTER TABLE categories ADD COLUMN hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000);
ALTER TABLE menu_items ADD COLUMN hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000);
UPDATE branches SET config_version = config_version + 1;   -- release delivery (0017 pattern)
```

No backfill (OQ-10b may add a pilot-tenant data step, as a separate owner-approved script, never inferred from names). Any Pro entitlement column is OQ-1.

### 5.2 Hub

No migration (§3.8 H-5). `ENGINE_STATE_VERSION` 7 (H-6); new fixtures `engine-log.v7.json` / `engine-state.v7.json`; the v6 fixtures stay as written.

### 5.3 Upcasters

None: `ItemAdded.hold_ms` and `FireDispatched.why` are optional; absent = `null` / no `why`.

---

## §6. Endpoints, commands and events

No new endpoint or command. Existing routes gain fields (validated by their Zod bodies, existing error codes):

| Route | Owner | New field |
|---|---|---|
| `PATCH /v1/admin/branches/:branch_id/settings` (01b §6.10) | 01b | `smart_priority: boolean` |
| `POST` / `PATCH /v1/admin/branches/:branch_id/stations[/:id]` (01a §6.9) | 01a | `weights: { dine_in?, takeaway?, delivery?, parking? }` (`null` per key = same as branch) |
| `POST` / `PATCH` categories (01a §6.13) | 01a | `hold_ms: number \| null` |
| `POST` / `PATCH` menu items (01a §6.14, §6.15) | 01a | `hold_ms: number \| null` |

Events: `FireDispatched.why?` (RC-2); `ItemAdded.hold_ms?` (H-2); `EngineConfigApplied` carries the three new config parts.

*Spec size note:* fewer than 5 endpoints (README budget says merge into a neighbour). The owner asked for a separate spec (2026-12-10); whether it is merged into 03a at approval is **OQ-14**.

---

## §7. Cross-cutting

- **7.1 Performance.** 03a §7.1 budgets stand (p99 ≤ 50 ms per submit, tick pass). R2's search is bounded per free unit by the bookings its interval overlaps on that station; R5 by the candidates of one station. Measured only by `pnpm test:perf` on the owner's machine / pilot hardware (never in the cloud or CI); no timing assert in the normal gate (03a AD-32).
- **7.2 Logging.** A backfill or a weight decision logs at `debug` with `order_item_id`, `why.rule`, `slack_ms` (no PII).
- **7.3 Folder placement.** Engine: `packages/engine/src/priority/` (smart rules), the switch read in `tick.ts` / `plan.ts` / `queued.ts`; tests beside the BEFORE files.

## §8. Client contract

Owner app (`apps/client`, entry `owner`): S-1 switch (Settings → Ordering), W-4 (`#/stations`), H-3 / H-4 (`#/menu`). Hub Pass page: Y-1. Strings `owner.kitchenPriority.*`, `pass.why.*`, English and Urdu.

## §9. Error catalogue additions

None (validation reuses `400 VALIDATION_FAILED`). OQ-1 may add one (e.g. a refused write of the switch on a branch without Pro).

---

## §10. Tests

### 10.1 OFF is today (gate for every 03d commit)

1. Every existing 03a engine and hub test, unchanged.
2. `priority-before.test.ts` unchanged (the BEFORE numbers and fire / done times).
3. AC-S.2: the sim day with the key absent vs `false` → identical event stream.

### 10.2 Before / after scenarios (`packages/engine/test/priority-after.test.ts`, same driver)

Each scenario of the BEFORE file runs again with the switch ON; the test names the rule it pins and asserts the AFTER values (or one value per open-question option until the owner answers):

| Scenario | AFTER assertion |
|---|---|
| S1 (1 Karahi slot, B at +2 … +19) | AC-2.2: B fires 39, done 59 at every arrival; `T_A` 40 kept; never past T. |
| S2 (2 slots, Z to +20) | AC-2.3: option A as BEFORE; option B: B done arrival + 20, A's karahi 20 → 40, food wait 0. |
| S3a, 3b, 3d | Fire order as BEFORE (a fired load is never pre-empted; least slack agrees). |
| S3c | AC-5.1: as BEFORE (no weight breaks TA2 / TA3's promise). |
| S3e | D's naan stays timed to its karahi unless OQ-4 "early pull within hold" (then D's naan 12 → 17, TA1 + TA2 17 → 22); TA1 never pushes D's naan past `T_D`. |
| New S3f | AC-5.2 (weight among the safe). |
| New S3g | AC-5.3 (a takeaway in a stream of dine-ins fires once σ ≤ ε; ready by `P`). |
| S4a | AC-3.1: S's fish 10 → 40, food wait 0. |
| S4b | AC-3.2 per OQ-4 option. |
| New S6 (O06 shape) | AC-4.1, AC-4.2 (parallel; packing only within hold), per OQ-7. |
| S5a, S5b | §3.12 gate table; the full order tables written to `PRIORITY_SIM_OUT` as for BEFORE. |

### 10.3 Property tests (engine, the same harness and the 03a §10.6 simulator days; seeded, several seeds per run in the normal gate kept small, AD-32)

- **P-1 No promise broken that today's engine keeps.** For each seeded day, run OFF and ON on the same script; every order with `ready ≤ P` OFF has `ready ≤ P` ON.
- **P-2 No starvation.** At every instant, no line with `σ ≤ ε` waits while a unit of its station is free or is taken by a line chosen by Q-4; for every order type, every order is ready by its `P` on days where OFF keeps them all.
- **P-3 Capacity.** No instant has more units booked or in flight than capacity (03a test 97, ON).
- **P-4 Backfill bounds.** No backfill moves a frozen, fired, cooking, priority or boosted line; no moved group lands past its `T`; no partner waits beyond its `h` because of a backfill.
- **P-5 Padding untouched.** Every planned land ≤ `T` except after a disturbance (overrun, capacity drop, boost, priority), exactly as 03a.
- **P-6 Replay.** With the switch toggled at random instants, `buildEngineState(log)` equals the live state after each event.
- **P-7 Toggle safety.** ON → OFF and OFF → ON never make a line late against `T` by themselves (M-3).
- **P-8 Partner can start.** No sync line fires while a partner's real earliest land is later than its own land + its hold window (R3).
- **P-9 Weight is safe.** Every `why.rule = 'order_type'` fire leaves every other candidate's `σ ≥ 0` at that instant.

### 10.4 Hub, cloud and client

- Cloud: migration (columns, CHECKs, release bump); settings, station, category, item routes accept and return the fields; S26 no-op writes; snapshot keys; tenant-wide bump for hold times, branch bump for station weights.
- Hub: `EngineConfigApplied` with the switch and weights; `FireDispatched.why` stored and replayed; `ItemAdded.hold_ms` copied by 02b; Pass renders Y-1 from the event.
- Client: owner switch hidden until entitled / gated (OQ-1); `#/stations` weights section shown only with the switch ON; category presets and item override; Pass line; English and Urdu.
- E2E (webapp-testing, pre-push set unchanged): one Pass card with a "why" line on a seeded ON branch.

### 10.5 Acceptance map

Every AC in §3 maps to one test above (story → AC → test), listed in the plan (`docs/plans/03d-plan.md`, step 5 of the pipeline).

---

## §11. Build order (for the plan; not built here)

1. Data: migration, wire schemas, snapshot keys, 02b copy (K-2 – K-5). 2. Engine state v7 and the switch read; OFF proofs (§10.1). 3. R3 (partner can start) + R4 (parallel). 4. R2 (backfill) at placement, then at the tick. 5. R5 (order) + station weights. 6. `why` + Pass line. 7. AFTER scenarios, properties, gate run; report to the owner. Steps 3–5 each land with their AFTER tests; the switch stays hidden until step 7 passes.

---

## §12. Definition of Done, open questions, deferred

### 12.1 Definition of Done

- §10.1 green on every commit; all §3 ACs and §10.3 properties green; §3.12 gate met on the harness and reported with the full tables; normal gate and CI green; owner approves the AFTER numbers before the switch is shown.

### 12.2 Checklist

- [ ] OFF identical (AC-S.1, AC-S.2) · [ ] R1–R6 ACs · [ ] W-, H-, RC-, Y-, QP-, M- ACs · [ ] P-1 – P-9 · [ ] gate table · [ ] cross-spec rows K-1 – K-8 applied by version bump · [ ] README row updated

### 12.3 Open questions for the owner (not decided here)

| # | Question | Why it matters / options |
|---|---|---|
| **OQ-1** | How is "Pro" decided and enforced? (plan field on the tenant set by us, a licence, a flag in the cloud admin; what an owner without Pro sees; may a non-Pro branch keep ON values?) | No plan / entitlement concept exists in any spec. Until answered the switch is hidden behind the release gate. |
| **OQ-2** | May a backfill spend an older line's **keep** minute (03a D6 second half), within `T` and the partner's hold? | A: keep protected → scenario 2 gains nothing (B still waits 18 min). B: keep spendable → B ready on arrival + 20, A still on `T`. Option B needs a Foundation D6 note (K-7). |
| **OQ-3** | With hold times, does `h(L)` replace `max_early_ms(L)` (1 min today) as how early a sync line may be ready before its group, and as the batch join cap? | Both say "how long a finished dish may wait". Keeping both is two settings for one idea; replacing changes placement for every sync line when ON. |
| **OQ-4** | May a **scheduled** line be pulled into freed capacity early, if its own finished dish then waits no longer than its hold time (so a queued line can use the later slot)? | The model lets only queued lines take freed capacity (R1). Yes: 4b's Q is ready 5 min sooner, 3e's takeaways 2 min sooner, at the cost of some food wait within hold. No: freed minutes before a scheduled booking may stay idle. |
| **OQ-5** | What is "slack nears zero" (ε)? | Options: the station's keep (1 min), a fixed 2 min, the line's own cook step, a branch setting. Sets how soon a low-weight type jumps the queue. |
| **OQ-6** | Does a line's slack include its cooking partner's hold time (`σ = min(promise slack, hold slack)`), or promise slack only? | The owner's Pass example ("T3's fish has been cooking 18 min") suggests the partner counts; the model text says "least slack to the promise". |
| **OQ-7** | When same-station siblings can't fit in parallel at the earliest `T`: advance `T` (longer quote, no food wait) or pack back to back anyway (today's quote, food wait over the hold)? | Trades the quote gate against the food-wait gate. |
| **OQ-8** | Station weight defaults, new and existing stations: "same as branch" (dine-in 100 / takeaway 200 today: takeaways first everywhere), neutral 100 for all, or a suggestion by station kind? **OQ-8b:** the UI: Higher / Normal / Lower (fixed values?) or a number field like the branch weights? | The owner's Tandoor example is the opposite of today's branch defaults. |
| **OQ-9** | Does the switch apply to EDF and FIFO stations too, or Waada Guard only (this draft)? | FIFO by design never re-plans; EDF has no keep and no weights. |
| **OQ-10** | A line with no hold time (item and category empty): 0 (never wait), today's `max_early_ms`, or a branch default? **OQ-10b:** which presets ship, and are the pilot tenant's categories pre-filled (by the owner, once) before the switch is used? | Every existing item starts with none. Names are never matched (global product). |
| **OQ-11** | Show the "why" line on station KDS screens too, or the Pass only? | |
| **OQ-12** | Do the quote, idle and food-wait gates apply to 5b (+8 min overruns) too, or only "broken ≤ 3"? | |
| **OQ-13** | Is "idle while a line waited" (200.5) the right idle measure for the gate? It counts a scheduled line's own planned wait, which R3 increases on purpose; the queued-only measure is 23.3 BEFORE. | The build reports both; the owner picks before the gate is judged. |
| **OQ-14** | Keep 03d as its own spec, or merge it into 03a at approval (README size budget: fewer than 5 endpoints)? | |
| **OQ-15** | Reading of rule 2's "its partner's hold time" for a booking with several partners or none: this draft reads it as "every partner of the moved booking still waits ≤ its own hold" (B-2 c), and a booking with no partner (an immediate line) can be moved only within its own `T` (usually not at all). Confirm. | Decides scenario outcomes; the AFTER tests pin whichever reading is confirmed. |

### 12.4 Deferred (out of scope for v1.0)

- Per-cook attribution at KDS screens ("who's on this station" at shift start), so reports can name the cook, not only the screen.
- Reports that read RC-5 (07).
- Learned cook times / hold times from real Done data (E4 P2).

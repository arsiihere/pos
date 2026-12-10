# 03d Smart Kitchen Priority — Spec v1.0 (FINAL, owner rulings 2026-12-10, rounds 1–5)

> **Status: v1.0 FINAL** (owner rulings 2026-12-10, rounds 1–5; lane `lane-05/priority-spec`). **Ready for the build lane's step 0** (§11: measure 5c in the BEFORE tests and prototype the rules on S1, S2, S4, 5a, 5b, 5c); the hostile review in a fresh session (pipeline step 4) and the plan follow. Built from the owner-approved model of 2026-12-10 (§3.0), the owner's revision of rules 1–2, the answers to OQ-1 – OQ-24 (§12.3), the owner's "What the customer is told" ruling (§3.10c), the round-4 batch fire setting (§3.3a), and the BEFORE report `docs/reviews/03a-priority-sim.md` (branch `lane-05/engine-priority` @ `ca385648`, tests `packages/engine/test/priority-before.test.ts`, driver `priority-before-kit.ts`). Base: `module-02b-tk`, **03a v1.2.20**, 01a v2.16, 01b v1.18, 01c v1.7, 02b v1.0.54, 03b v1.0.33, Foundation v1.18. Docs only; nothing is built. §12.5 holds the measured BEFORE of scenario 5c and the reachability check of every gate. OQ-17 and OQ-25 are answered (round 4), OQ-26 in round 5. **No open questions remain: the spec is complete for step 0 and the build.**

**Packaging as a paid plugin is decided later.**

### Changes from the v1.0 draft (owner, 2026-12-10)

| Ruling | Where |
|---|---|
| **Revision of rules 1–2:** a backfill may push a booking past its `T` by up to its partner dish's hold time and may use the promise padding, always leaving 1 min: `P` is never broken by a plan. A booking with no partner moves only within its padding minus 1 min. Was (draft): never past `T`, padding protected. | §2.4, §3.3 B-2 |
| Round 1: OQ-2 keep margin may be spent · OQ-3 hold time and `max_early_ms` both stay · OQ-4 early pull within the line's own hold · OQ-5 ε = 2 min · OQ-6 slack includes the partner's hold · OQ-7 back to back within hold, else a later `T` · OQ-8 Higher / Normal / Lower, default Normal, pilot Tandoor dine-in Higher · OQ-9 Waada Guard only · OQ-10 item → category preset → 0, pilot categories pre-filled · OQ-11 "why" on KDS too · OQ-13 gate on queued-only idle · OQ-14 03d stays separate · OQ-15 confirmed · Foundation v1.19 packing note approved | §3, §12.3 |
| **Round 2, OQ-1 changed:** no plugin / entitlement system for now. The switch is a **per-branch setting only a platform admin can turn on**; ε, padding reserve, keep-margin use and early pull are platform-admin per-branch settings with defaults. Plugin dependency removed. | §3.1, §3.1a, §4, §5, §6 |
| **OQ-16:** on the overloaded rush (5a / 5b) the average quote must be no worse than BEFORE and the honesty gap (`P − real ready`) must shrink; S1 / S2 targets as calculated; **new scenario 5c** at ~85 % load: average quote −20 %, 0 broken, food wait and queued idle below BEFORE (5c BEFORE measured, §12.5) | §3.12, §12.5 |
| OQ-17 (round 2–3: open, both Tandoor options written; answered in round 4, below) | §3.3 B-6, §3.3a |
| **OQ-18:** the early pull may use a pan that was already idle and works at placement too, within the line's hold | §3.2 |
| **OQ-19:** the switch is off by default; turned on after the shadow week | §3.1 |
| **OQ-20:** shadow mode specified | §3.14 |
| **OQ-21:** never accept a broken promise: if the prototype breaks one on 5a, raise the padding reserve to 2 min and re-run | §3.12, §11 |
| Pilot readiness: three gates before the pilot runs with the switch on | §3.13 |
| **Round 3, OQ-22:** 5c's quote gate is **both** average quote −5 % (26.1 → ≤ 24.8) **and** worst quote −20 % (54 → ≤ 43), with 0 broken promises and food wait / queued idle below BEFORE; no padding change for the gate | §3.12, §12.5 |
| **OQ-23:** shadow mode is a platform-admin per-branch setting, off by default, turned on for the pilot's shadow week (as written) | §3.1a, §3.14 |
| **OQ-24:** 5c = the same 36 orders with arrival times doubled (Handi ≈ 84 %, Karahi ≈ 76 %), stated in the gate table | §3.12 |
| S4b's later ready (inside the promise, the food stays hot) is accepted as an **intended trade-off** of R3 | §3.4 AC-3.2, §12.5 |
| **New section "What the customer is told"** (owner ruling): one "Ready by {time}" (the promise `P`), never a range; `P` is the hard cap for every order type, levels only reorder lines whose promises all stay safe; a takeaway with a stated pickup is timed to the pickup, not cooked early; "Token {n} · Ready" on the customer display when a takeaway is ready (layout with the bill being paid: OQ-25); SMS / WhatsApp later | §3.10c, §4.4 K-9, K-10 |
| **Round 4, OQ-17:** batch stations keep the batch model; new per-station **owner** setting **"When to fire a batch"**: Fire now (today, the default) · Wait to fill up to N min · Full loads only. The promise stays above every policy: the quote is honest for the chosen policy, and the policy is never silently overridden. Gates run with Fire now; Wait / Full only are extra report rows on S3 and 5c. The slot model (T1) stays an alternative a kitchen chooses by its station type. | §3.3 B-6, §3.3a, §5.1, §6, §3.12, §10.2 |
| **OQ-25:** deferred. The customer display stays as today in v1.0; "Token {n} · Ready" moves to **takeaway tier 2** (future). "Ready by {time}" stays on the cashier, slip and receipt. | §3.10c, K-9 |
| **Round 5, OQ-26:** (a) under Full loads only the owner also sets N (max wait), used only to quote and to trigger the promise guard; the load still fires only when full or by the guard · (b) the setting works with Smart kitchen priority on or off · (c) v1.0 offers it on Waada Guard batch stations only; EDF / FIFO batch stations keep today's firing | §3.3a BF-1, BF-2, BF-4, BF-7, BF-8 |

---

## §1. Header

| | |
|---|---|
| Module | 03d Smart Kitchen Priority: a per-branch setting, turned on only by a platform admin, that changes how `@pos/engine` (03a) places and fires waiting lines on Waada Guard stations; plus a shadow mode that computes the same plan without acting on it |
| Version | **v1.0 FINAL** |
| Depends on | 03a v1.2.20 (engine, `isQueued`, EF-1, FB-1, FB-2, STAB-7); 01a v2.16 (stations, categories, menu items, `branch_engine_settings`, snapshot V4, the cloud CLI `set-branch-settings` pattern, S26 config audit); 01b v1.18 (§6.10 owner branch settings wire: unchanged, the new switch is not on it); 01c v1.7 (§4.3 `ItemAdded`); 02b v1.0.54 (writes `ItemAdded`); 03b v1.0.33 (Pass, KDS) |
| Inherits | Shared Standards from Foundation v1.18 §6, not redefined |
| Stories | Owner model "Smart kitchen priority" (2026-12-10), kitchen stories K0–K14 below; E4 "Hold-and-fire dispatch" (P1) as the base it changes |
| Rigor | T2 (CLAUDE.md). Concurrency is unchanged (one writer, pure engine). The risk is a scheduling bug that breaks a promise today's engine keeps; the property tests (§10.3), shadow mode (§3.14) and the three pilot gates (§3.13) are the guard. |

**In scope:** the per-branch switch and its platform-admin policies; the per-station "When to fire a batch" owner setting (§3.3a); R1–R6 when ON; the per-station order-type level; the hold time per dish; the "why this first" line on the Pass and KDS; what is recorded; the switch changed mid-day; shadow mode and its daily report; the release gate (R7); pilot readiness; what the customer is told (§3.10c); tests.

**Out of scope (v1.0):** packaging as a paid plugin (decided later); a platform-admin web screen (the CLI is the path, §3.1); per-cook attribution at KDS screens ("who's on this station" at shift start); learned cook / hold times (E4 P2); EDF and FIFO stations (OQ-9: unchanged); owner-facing reports that read the new data (07); telling the customer by SMS / WhatsApp that a takeaway is ready, and "Token {n} · Ready" on the customer display (both future, takeaway tier 2; §3.10c CT-4, CT-6).

**Global product rule (owner).** Every rule reads a station's **kind and settings** (`station_type`, `policy`, capacity, `completion_mode`, `is_counter`, the new levels) and an item's settings (serve mode, cook time, hold time). No rule reads a station's, category's or item's **name**. "Tandoor", "Karahi", "naan" here are examples only; pilot values are data (§3.7, §3.8).

---

## §2. Existing architecture that must not change

1. **OFF = 03a exactly.** With the switch OFF (the default; the branch setting off, or the snapshot key absent) every placement, fire, event and number is 03a v1.2.20's. `priority-before.test.ts` and every existing 03a test pass unchanged.
2. **Pure engine, events only** (03a §2.1, D44, D45). The switch and policies are read from `state.config` (set by `EngineConfigApplied`), never from a clock or a host flag; replay rebuilds the same state.
3. **A promise shown never moves** (03a P-2, D13). `T` and `P` are written into `OrderPlaced` and never recomputed.
4. **`P` is never broken by a plan** (owner revision 2026-12-10). A backfill may use a booking's promise padding (`P − T`) but always leaves at least the **padding reserve** (platform-admin setting `smart_padding_reserve_ms`, default 1 min; 2 min if the 5a prototype needs it, OQ-21): no planning decision of this spec lands a group later than `P − reserve`. Overruns, late Starts and boosts can still make an order late, as today (FB-1 caps shifts at `P`). This replaces, with the switch ON, 03a D6's "padding is never consumed by other orders" and "the last keep of an older line is never given to a newer order" (OQ-2); Foundation v1.19 note K-7.
5. **No booking exceeds capacity** (03a test 97). **No re-plan writes an event** (D13). **The freeze window holds** (D15: only boost and a capacity change move a frozen line; R2 never moves one).
6. **Real times stay the truth** (03a EF-2). `ItemStarted.started_at`, `ItemDone.done_at`, `source`, `actor_id`, `device_id` are what happened; nothing here infers or invents a Start or a Done.
7. **Manual overrides win and are recorded:** boost (`OrderBoosted`), Give me more (`FireDispatched { reason: 'pulled' }`), the Pass's Start now (03b KQ18-4), expedite.
8. **One writer, one tick loop, one reducer** (03a §2.2, §2.3, §2.6). No new tick. Shadow mode (§3.14) reads the same state after commit and never writes an event.

---

## §3. Domain rules

### 3.0 The model (owner, 2026-12-10, as revised) and words

1. *Scheduled vs queued:* SCHEDULED lines (finish together with other lines, or timed to a promise) fire at their planned time; QUEUED lines (`isQueued`: waiting only for capacity) fire as soon as capacity frees. A scheduled line may be pulled early into a free pan (freed or already idle, at a tick or at placement) when it then waits no longer than its own hold time (OQ-4, OQ-18).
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
| **Platform admin** | the operator of the platform (us), acting through the cloud CLI with `SystemContext` (01a `set-branch-settings` pattern); never an owner or staff role |

### 3.1 The switch (S-1 – S-5)

**Story K0.** *The platform team wants to try "Smart kitchen priority" at one branch. It stays off until a week of shadow running has shown what it would have done; then a platform admin turns it on, and can turn it off the same evening without anyone losing an order or a promise. The restaurant owner never sees the switch; they only set how long each dish can wait and who goes first at each station.*

- **S-1 Setting.** `branch_engine_settings.smart_priority BOOLEAN NOT NULL DEFAULT false` (OQ-19: off by default; turned on after the shadow week, §3.13). Packaging as a paid plugin is decided later.
- **S-2 Who.** Only a **platform admin** changes it, through the cloud CLI `set-kitchen-priority` (new, beside `set-branch-settings`; `SystemContext`; lock the branch's settings row → validate → update → one `config_audit` row with actor `cli` → bump this branch's `config_version`; any failure writes nothing; an unchanged value writes no audit row and no bump, S26). It is **not** on the owner branch settings wire (01b §6.10 neither returns nor accepts it) nor on any owner or staff page.
- **S-3 To the hub.** The snapshot builder adds the optional key `engine_settings.smart_priority: { enabled, shadow, epsilon_ms, padding_reserve_ms, keep_spendable, early_pull }` (absent = OFF and no shadow, R29; the builder always sends it, +0 queries: the columns are in the existing `branch_engine_settings` statement). `EngineConfigApplied` folds it into `state.config.smart_priority`.
- **S-4** OFF: §2.1. ON: R1–R6 on every smart station; every other 03a rule stays as §3.10 lists.
- **S-5** The switch never changes a recorded fact (`OrderPlaced.T / P`, `FireDispatched`, `ItemStarted`, `ItemDone`); mid-day changes: §3.11.

**AC-S.1** Given a snapshot with no `smart_priority` key, when BEFORE scenarios S1–S5 run, then every number and fire / done time equals the BEFORE table.
**AC-S.2** Given the same seeded rush with the key absent and with `enabled: false, shadow: false`, then the event streams are identical after the envelope ids.
**AC-S.3** Given a new branch, then `smart_priority` is `false` and the snapshot carries `enabled: false`.
**AC-S.4** Given an owner session, then no owner route returns or accepts `smart_priority` or a policy, and no page shows them; `set-kitchen-priority --branch B --on` by the CLI writes one audit row (actor `cli`) and one bump; running it again writes nothing.

### 3.1a Platform-admin policies (PL-1 – PL-3)

- **PL-1** The numeric choices of this spec are per-branch settings with defaults, changed only by a platform admin (same CLI, flags per policy), never shown to the owner:

  | Column (`branch_engine_settings`) | Default | Range | Used by |
  |---|---|---|---|
  | `smart_epsilon_ms` (ε, "slack near zero") | 120 000 (2 min, OQ-5) | 0 – 600 000 | R5 Q-3 |
  | `smart_padding_reserve_ms` (padding always left) | 60 000 (1 min); **120 000** if the 5a prototype breaks a promise (OQ-21, §3.12) | 0 – 600 000; the engine uses `min(reserve, padding)` of each group | §2.4, R2 |
  | `smart_keep_spendable` | `true` (OQ-2) | boolean | R2 B-3 |
  | `smart_early_pull` | `true` (OQ-4, OQ-18) | boolean | R1 |
  | `smart_shadow` | `false` (OQ-23) | boolean | §3.14 |

- **PL-2** Delivered by S-3; an absent policy key on the hub reads the default.
- **PL-3** Changing a policy is a config change like the switch (§3.11).

### 3.2 R1 — Scheduled vs queued, and the early pull (E-1 – E-4)

**Story K1.** *A table orders a fish (40 min) and a karahi (20 min) "to come together": the karahi should not go on at the start. A takeaway karahi waits for nothing but a free pan, so it goes on the moment one frees. And when a pan is free and a takeaway is waiting behind the table's karahi, the table's karahi may go on a little early — if it will then sit no longer than a karahi can sit — so the takeaway's turn comes sooner.*

**Rule.** 03a v1.2.20 EF-1 is the base: a waiting line is **queued** at t when it is late only because of its station's queue (`isQueued`), else **scheduled**. A scheduled line fires at its planned fire; a queued line is a candidate for free capacity at any now. With the switch ON:

- **E-1** R3 changes the partner test (a partner's land is read from when it can actually start).
- **E-2 Early pull (OQ-4, OQ-18; policy `smart_early_pull`).** A scheduled line L may be moved **earlier** onto a free unit of its station — a unit that just freed or one already idle, **at a tick or at placement** — when, after the move, its finished dish waits for its group no longer than its own hold time: `group land − land(L) ≤ h(L)`. It is moved only as far as needed, and **only when the move lets another line start earlier** (a queued line at a tick, or the new order's line at placement); with nothing to gain no line is pulled (no needless food wait).
- **E-3 Frozen lines.** At **placement** (a re-plan) a frozen line is fixed and is never pulled (D15). At a **tick** an early pull may fire a frozen line, as 03a's auto-fill already fires frozen lines early (§3.6.1 item 2); a fired line is never moved.
- **E-4** Never pulled: a line with `h = 0`; a held pickup line (03a §3.5.8: the pickup is not a partner dish); a priority or boosted line (they already go first).

Which candidate takes a unit is R5's; at placement the option that gives the new line the earliest land wins (backfill B-2 or early pull), ties to the option with less added food wait.

**AC-1.1** Given a takeaway karahi Q waiting behind a busy single slot, when the slot frees and no other candidate has less slack, then Q fires at that instant.
**AC-1.2** Given the fish + karahi table with the karahi planned at 20 and nothing waiting behind it, then the karahi fires at 20 (`why.rule = 'planned'`), even with the pan idle.
**AC-1.3 (S4b)** One Karahi slot frees at 15; S's karahi planned 20 for its fish landing 40, hold 8; Q waits behind it: S's karahi is pulled to 15 (waits 5 ≤ 8, `why.rule = 'early_pull'`), Q 35 → 55.
**AC-1.4 (S1, B at +10)** One Karahi slot idle from 0; A's karahi booked 19 → 39 for its fish landing 40 (hold 8); B (karahi 20) at +10: at placement A's karahi is pulled to 12 → 32 (waits 8 = its hold) and B is planned 32 → 52 (`T_B` 52, `P_B` 55; BEFORE 59 / 62).
**AC-1.5 (frozen at placement)** S1 with B at +17: at placement A's karahi (fire 19) is frozen and not moved, B is planned 39 → 59; at the tick at 17 A's karahi is early-pulled 17 → 37 (waits 3) and B fires 37 → 57 (its promise, set at placement, unchanged).
**AC-1.6** A line with `h = 0`, or a held pickup line, is never pulled early.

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
- **B-6 Batch (OQ-17, answered round 4).** On a batch station a booking is a whole load; moving it moves every member, so (b)–(d) are checked for every member's group. Whether a backfill may fire a **part load** (fewer pieces than fit) follows the station's **"When to fire a batch"** setting (§3.3a), never a smart-only rule: **Fire now** (default) → a part load may backfill (BEFORE 3e: a 4-naan takeaway fires alone at 12 and pushes D's naan load 14 → 17; the next takeaways come out 3–5 min later than today because the oven ran half full; this is the default kitchen's choice and is reported, §10.2); **Wait to fill** → a backfilled part load may wait for joiners up to N min first (BF-3); **Full loads only** → only a full load backfills (BF-4).
  - **The slot alternative (was T1).** A kitchen that puts pieces in one by one sets the station's **type** to *slot* with a capacity of pieces (an existing station setting, 01a §6.9): B-1 / B-2 then apply per unit as on any slot station, and the batch rules (BQ-1, BQ-2, freshness join, §3.3a) do not apply. Product behaviour, chosen per station by its settings; never by its name.
- **B-7** The partner's hold `h(p)` is the D25 copy on the line (§3.8); `h = 0` means p's group cannot be pushed past p's land.

**AC-2.1 (gap)** Given one slot with a booking at 30 and a queued 10-min line at 5, then it fires at 5 and the booking stays at 30.
**AC-2.2 (S1, owner case)** BEFORE scenario 1 (one Karahi slot; A: fish 40 + karahi 20 together, `T_A` 40, `P_A` 43, A's karahi booked 19 → 39; fish hold 5; B: karahi 20):
- **B at +2:** B fires on arrival, 2 → 22; A's karahi moves to 22 → 42: 2 min past `T_A`, the fish waits 2 ≤ 5, A lands 42 ≤ `P_A − 1` = 42. B: `T` 22, `P` 25.
- **B at +10, +15, +17, +19:** B cannot backfill (A's karahi would land 50 / 55 / 57 / 59: the fish would wait 10 / 15 / 17 / 19 > 5, and past `P_A − 1`). The early pull (R1 E-2) helps instead at +10, +15, +17 (§12.5); at +19 B fires at 39 as BEFORE.
**AC-2.3 (S2, keep spent)** BEFORE scenario 2 (two Karahi slots, Z busy to +20; A's karahi 19 → 39 by the keep cushion): for B at +2, +10, +15 A's karahi moves 19 → 20 (lands 40 = `T_A`, keep spent) and B fires on arrival (done 22 / 30 / 35). For B at **+17 and +19** A's karahi is **frozen** (fire 19 ≤ now + 2 min), so B fires at 20, done 40, as BEFORE (an early pull of A's karahi onto the free unit would not let B start sooner: E-2 does nothing).
**AC-2.4 (frozen)** No backfill moves a booking within `freeze_ms` of its fire.
**AC-2.5 (hold)** Given a booking whose cooking partner has `h` 2 min and would wait 3, then the backfill is refused.
**AC-2.6 (reserve)** Given a booking whose group would land at `P − 30 s` with reserve 1 min, then the backfill is refused; with the policy at 0 it is allowed to `P`.
**AC-2.7 (no partner)** Given an immediate booking with padding 3 min, then a backfill may push it at most 2 min past its `T`.
**AC-2.8 (no event at placement)** A submit whose placement backfills has no event for the moved bookings, and replay reproduces their fires.

### 3.3a When to fire a batch (owner setting, OQ-17 round 4; BF-1 – BF-9)

**Story K14.** *Kitchens run their ovens differently. One fires whatever bread is waiting the moment the oven is free; another waits a few minutes to fill the oven because a full tandoor saves gas and time; another only ever fires full loads. The product follows the kitchen's choice per station, tells the customer the truth for that choice, and never breaks a promise for it.*

- **BF-1 Setting.** Per **batch** station (`station_type = 'batch'`) whose policy is **Waada Guard** (OQ-26 (c)); EDF / FIFO batch stations keep today's firing and do not offer the setting in v1.0. Owner-facing: **"When to fire a batch"** with three choices:
  1. **Fire now** — any waiting load fires at its planned fire (or by early fill / backfill) with whatever members it has, plus the pull-in at fire: **today's 03a v1.2.20 behaviour, the default**. No restaurant's behaviour changes by itself.
  2. **Wait to fill** — a load that is due but not full waits for joiners up to **N min** (the owner picks N: whole minutes 1–30), then fires what is there; it fires at once when it becomes full.
  3. **Full loads only** — a load fires only when full (subject to BF-5); the owner also sets **N (max wait)**, whole minutes 1–30, used only to quote (BF-4) and to trigger the promise guard (BF-5) (OQ-26 (a)).
- **BF-2 Read** by the engine whether the Smart kitchen priority switch is ON or OFF (it is the kitchen's way of working, not a priority rule; OQ-26 (b)). With **Fire now** the engine is exactly 03a v1.2.20 (P-13); the other two are new engine behaviour added to 03a by K-1.
- **BF-3 Honest quote, Wait to fill.** Placement plans a load that is not full from the orders already placed to fire at `min(the time it becomes full, its earliest fire + N)`; so `T` and `P` include the wait (a longer promise than Fire now when the oven is not filling). If joiners fill it sooner it fires sooner: ready earlier, inside `P`. A joiner never moves an older load's promise.
- **BF-4 Honest quote, Full loads only (OQ-26 (a)).** Placement plans a load that is not full from the orders already placed to fire at `min(the time it becomes full, its earliest fire + N)`, as BF-3, so `T` and `P` include up to N of waiting. Unlike Wait to fill, the load does **not** fire when N passes: it still fires only when full, or by the promise guard (BF-5), recorded as `promise_guard` and shown. N is never a fire time on its own.
- **BF-5 The promise stays above every policy.** If waiting any longer would land a member of a waiting load past `P − padding_reserve_ms` (after an overrun, a capacity drop or a boost changed the plan), the load fires now with what it has: `FireDispatched.why = { rule: 'promise_guard', policy, members, missing }`, shown on the Pass and KDS "why" line ("Fired 3 of 6 naan: T3's promise") and counted in the shadow / day report. Never silent; the setting itself is never changed by the engine.
- **BF-6 With the switch ON.** R2 backfill and R1 / R5 hand a free oven to a load only as the policy allows (B-6); levels reorder loads among safe ones (Q-5) under every policy.
- **BF-7 Where.** Cloud `stations.batch_fire_policy TEXT NOT NULL DEFAULT 'fire_now' CHECK (IN ('fire_now','wait_to_fill','full_only'))`, `stations.batch_fill_wait_ms INT NULL` (60000 – 1800000, whole minutes; required for `wait_to_fill` and `full_only` (OQ-26 (a)); else null). Snapshot `stations[].batch_fire: { policy, wait_ms? }` (absent = Fire now, R29). Branch-level data (01a S8), one `config_version` bump. A slot station or an EDF / FIFO batch station with a non-default value, or a `wait_to_fill` / `full_only` without `wait_ms` → `400 VALIDATION_FAILED` (no new code). A Waada Guard batch station whose policy is later changed to EDF / FIFO keeps its stored value, which the engine ignores (Fire now) while the policy is not Waada Guard.
- **BF-8 UI (owner app, `#/stations`, station form, batch stations only).** Shown only on batch stations whose policy is Waada Guard. Section **"When to fire a batch"**: three radio choices with one help line each — "Fire now: start whatever is waiting as soon as the oven is free." · "Wait to fill: wait up to [N] min for more, then start what's there. Customers are quoted the longer time." · "Full loads only: start only full loads; quote as if waiting up to [N] min. If a customer's promised time is at risk, a part load starts anyway and the screen says why." Footer: "A customer's promised time always comes first." English and Urdu (01a S49). A pointer: "Pieces go in one by one? Set this station's type to Slot."
- **BF-9 Mid-day change.** A policy change applies from its `EngineConfigApplied` at the next pass; fired loads never move; promises already given keep their value; a load whose new plan would pass `P − reserve` fires by BF-5.

**AC-BF.1** Default station → snapshot omits `batch_fire`; every 03a batch test passes unchanged (P-13).
**AC-BF.2** Wait to fill, N = 3, an idle 6-naan oven, a 2-naan order at 0 (bake 8) → quoted with fire 3 (`T` 11); a 4-naan order joins at 2 → the load is full and fires at 2, ready 10 (inside both promises).
**AC-BF.3** Wait to fill, N = 3, nobody joins → fires at 3 with 2 naan (`why.rule = 'planned'`, the planned wait over).
**AC-BF.4** Full loads only, an overrun leaves a 4-of-6 load whose member would pass `P − reserve` → it fires with 4 (`why.rule = 'promise_guard'`) and the Pass shows why.
**AC-BF.5** Slot station, or an EDF / FIFO batch station, with a non-default `batch_fire_policy` → `400 VALIDATION_FAILED`; `full_only` without `wait_ms` → `400`.
**AC-BF.6** Full loads only, N = 3, an idle 6-naan oven, a 2-naan order at 0 (bake 8) → quoted with fire 3 (`T` 11, `P` 14); nobody joins → the load does not fire at 3; it fires at the guard (the latest fire that lands by `P − reserve` = 13 → fire 5), `why.rule = 'promise_guard'`, ready 13 inside `P`.
**AC-BF.7** Switch OFF, Wait to fill → the same fires as AC-BF.2 / AC-BF.3 (OQ-26 (b)).

### 3.4 R3 — Never early while the partner can't start (P-1 – P-3)

**Story K3.** *A table orders a karahi and a handi together. The handi station is full for half an hour. Today the karahi goes on at once "because the handi could land sooner" and sits on the pass for 33 minutes (rush O21). The karahi should go on when the handi can actually start.*

- **P-1** In `isQueued` (03a EF-1, "a slower partner"), an unfired partner `p`'s land from `t` is `earliestStart(p, t) + prep + cook + carry`: the earliest fit of `p` on its station (or best allowed station, 03a §3.5.5) **against the fixed lines and every booking ahead of p in that station's queue**, not `t`. A cooking partner's land is its live end.
- **P-2** So a line whose partner cannot start is **scheduled**: it fires no earlier than the planned placement allows, i.e. `max_early_ms(L)` before its group (OQ-3: `max_early_ms` stays the placement window in v1.0; the hold time governs only R1's early pull, R2 and R4).
- **P-3** When the partner's station frees earlier (Done, void), FB-2 pulls the partner and the line follows at the next pass.

**AC-3.1 (S4a)** One Karahi slot; X karahi 0 → 20; S at +1: fish 30 + karahi 20 together; Q karahi at +2. Then S's fish fires at **10** (BEFORE 1), done 40; S's karahi 20 → 40; food wait 0 (BEFORE 9).
**AC-3.2 (S4b)** X done at 15: S's fish still fired at 10; S's karahi early-pulled 15 → 35 (R1, waits 5 ≤ 8); Q 35 → 55; food wait 5 (BEFORE 4). Q cannot backfill at 15: it would push S's karahi to 35 → 55 (the fish would wait 15 > 5, past `P_S − 1`). S is ready at 40 (BEFORE 35): **an intended trade-off, accepted by the owner (2026-12-10)**: still 3 min inside S's promise, and the karahi does not sit on the pass for the fish; R3 is not loosened when a station frees earlier than planned.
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
- **W-2 Read** only by R5 (Q-4, Q-5) on smart stations, and by shadow mode.
- **W-3 Defaults:** Normal for every order type on every station. **Pilot data** (not product code): the pilot's Tandoor station is set to dine-in = Higher by the pilot setup data, entered by the owner or support through the station form (never inferred from the name).
- **W-4 UI (owner app, `#/stations`, station form).** Always shown (it also feeds shadow mode, §3.14): section **"Who goes first when this station frees up"**, one row per order type the branch uses, a select **Higher / Normal / Lower**. Help line: "Only decides between orders that will all still be on time. An order close to its promise always goes first. Used when Smart kitchen priority is on for this branch." English and Urdu (01a S49).
- **W-5** An unknown value → `400 VALIDATION_FAILED` (no new code).

**AC-W.1** No levels set → snapshot omits `levels`; R5 reads all Normal.
**AC-W.2** Tandoor dine-in Higher → one `config_version` bump for the branch; the hub's next `EngineConfigApplied` carries it.
**AC-W.3** Switch OFF → a level change changes no fire.

### 3.8 R6 — Hold time per dish (H-1 – H-6)

**Story K7.** *Naan goes leathery in three minutes; a karahi is fine for eight; daal and nihari for ten; fried fish five; chai two. The screen should know, so it never parks a naan, but does not panic about a daal.*

- **H-1 Meaning.** `hold_ms`: how long a finished dish may wait for its partners without losing quality. Read by R1 (early pull), R2 (B-2 b), R4 (L-2), `σH` and shadow mode. Never a promise, never a cook time; `max_early_ms` stays as it is (OQ-3).
- **H-2 Where.** Tenant-level menu data in the cloud (01a S8, every branch bumps):
  - `categories.hold_ms INT NULL CHECK (BETWEEN 0 AND 3600000)`: the category preset;
  - `menu_items.hold_ms INT NULL` (same check): the item's own value;
  - **effective** = item ?? category ?? **0** (OQ-10). 0 = the dish never waits: its group is never pushed past it, and it is never pulled early.
  - The snapshot item carries the effective `hold_ms: number` (optional key, absent = 0, R29), built in the existing items statement (+0 queries; the build confirms the count against 01a §6.1).
  - 02b copies it onto `ItemAdded.hold_ms` (D25 copy, like `max_delay_ms`); the engine reads `EngineLine.hold_ms`.
- **H-3 Presets (owner list).** The category form offers "Hold time" with preset chips **Bread 3 · Grill / tikka 5 · Fish 5 · Curry (karahi / handi) 8 · Slow-cooked (daal / nihari / paye) 10 · Tea / drinks 2 · Custom** and a minutes field. A preset is a value the owner picks; nothing matches category names. **Pilot data:** the pilot's categories ship pre-filled with these presets in its setup data (OQ-10), reviewed by the owner.
- **H-4 Item override.** Item form, Kitchen section: "Hold time: from category (n min)" with an override field (minutes, stored as ms). Always shown, like the category preset (they also feed shadow mode).
- **H-5 Migration.** One cloud migration `NNNN_kitchen_priority.sql` (number at merge, README "Migration numbers"; next free today 0030): the four `stations.level_*`, `stations.batch_fire_policy` / `batch_fill_wait_ms` (§3.3a), `categories.hold_ms`, `menu_items.hold_ms`; release bump `UPDATE branches SET config_version = config_version + 1;` (0017 pattern). The same migration adds the switch and the platform-admin policies to `branch_engine_settings` (§5.1). **No hub migration** (the hub reads the snapshot in memory; the new event fields are optional payload fields).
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
- **RC-4** The switch and policy values in force are in `EngineConfigApplied` (with `config_version`); who changed them is the cloud `config_audit` row of the CLI (actor `cli`).
- **RC-5** Available to a later report (07): quote, real ready, late vs `P`, food wait from real Dones, `why.rule`, displaced minutes, overrides by actor. Per-cook attribution at KDS screens is future.

**AC-RC.1** A backfill at a tick → `why.rule = 'backfill'` with `displaced`; the displaced fires match `by_ms`.
**AC-RC.2** Switch OFF → no `why`.
**AC-RC.3** A partner fired but not started → no Start is recorded; the "why" line says "fired n min ago".

### 3.10 Interaction with existing settings (switch ON)

| Setting / rule (03a unless noted) | ON | Notes |
|---|---|---|
| Promise padding (D6, first half) | **Replaced:** usable by R2 down to `padding_reserve_ms` (1 min) | §2.4; Foundation note K-7. |
| Keep margin `min_slack_keep_ms` (D6, second half) | **Spendable** by R2 (policy `keep_spendable`, default yes) | Pass 1 still places at `d − keep`. |
| Freeze `freeze_ms` (D15) | **Keep** | R2 never moves a frozen line; an early pull fires one only at a tick, as auto-fill does (E-3). |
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

### 3.10c What the customer is told (owner ruling, 2026-12-10; CT-1 – CT-6)

**Story K13.** *A takeaway customer is told "about 25 to 35 minutes". They hear 25, come back at 25 and stand at the counter for ten minutes. Tell them one time, the latest one, and keep it. If the food is ready sooner, tell them it is ready. A customer who says "I'll come at 8:40" wants hot food at 8:40, not food that has sat since 8:20.*

These rules hold with the switch ON or OFF; the switch only makes early-ready orders more common.

- **CT-1 One time, the latest.** What the customer is told — by the cashier, on the token slip and on the receipt — is the order's one promised ready time, shown as **"Ready by {time}"**: the promise `P` as stored once at accept (05 L1 `orders.ready_at_ms`, 03a RT-1 `readyAtAccept`). Never a range, never an earlier figure ("customers anchor on the earlier number, come early and wait"). Customer-facing text that today reads "Ready ~{time}" reads "Ready by {time}" (K-9). Staff screens keep their clocks (the counter rail's and the Pass's "Ready ~{planned}", 02b `counterTimeOf`; the cart's per-part rows): they are not what the customer is told; the cashier reads the cart's "All ready by".
- **CT-2 The promise is the hard cap for every order type.** No plan places an order's ready time after its `P` (§2.4, B-2; properties P-1, P-5). Order-type levels (§3.7; e.g. dine-in Higher on the Tandoor) only reorder lines whose promises all stay safe (Q-4), and a line whose slack nears zero goes first whatever its type (Q-3, Q-6): a takeaway is **never pushed past its promise** to serve a table first.
- **CT-3 A stated pickup is timed to the pickup.** A takeaway whose customer says when they will come ("I'll come at 8:40") carries `pickup_at_ms` (02b §3.2 step 2b; takeaway only). The cashier asks for it on the **takeaway counter's cart**: the **pickup chips** ("+15", …; 02b QR3-3) or **"Time…"** for a typed time (02b QK-4); a time the day cannot hold is refused with `422 PICKUP_TIME_INVALID` (nothing appended), and the cart warns before Send when the kitchen cannot make it (02b CT-1). The kitchen targets the pickup (03a §3.5.8, PK2-1: kitchen target = pickup − padding; `P` = the pickup when the kitchen makes it). With the switch ON its lines are **scheduled** lines that land for the pickup: never queued, never early-pulled (E-4), never moved by a backfill (B-1 (a)); R5 never gives them a freed slot ahead of their plan. They are not cooked early.
- **CT-4 Ready before the promise (deferred, OQ-25 round 4).** The customer display stays as today in v1.0 (05 QA7-2: the bill being paid only). Showing **"Token {n} · Ready"** on the customer display when a takeaway is ready (usually before its `P`) moves to **takeaway tier 2** (future).
- **CT-5** Dine-in is served at the table and parking at the car; no ready message is planned for them.
- **CT-6 Future (out of scope v1.0, takeaway tier 2):** "Token {n} · Ready" on the customer display (CT-4) and telling the customer by SMS / WhatsApp that the takeaway is ready (needs the customer's phone and a messaging provider; a later spec).

**AC-CT.1** A takeaway accepted with `P` 20:15 → the token slip and the receipt read "Ready by 8:15 PM" and the cashier's cart shows "All ready by 8:15 PM" (Urdu in the same form); no customer-facing text shows a range or an earlier time.
**AC-CT.2** Switch ON, Tandoor dine-in Higher, a takeaway on the Tandoor with rising dine-in rounds → the takeaway is ready by its `P` (properties P-2, P-9).
**AC-CT.3** Switch ON, a takeaway with pickup 20:40 and an idle pan at 20:00 → its lines fire at their planned fire for 20:40 (`why.rule = 'planned'`), not earlier; no early pull or backfill moves them.
**AC-CT.4** The customer display is unchanged in v1.0 (05's display tests pass as they are).

### 3.11 Switch or policy changed mid-day (M-1 – M-5)

**Story K10.** *At 8 pm a platform admin turns the switch on for the branch. Nothing already on a pan moves; no promise changes; the next decisions get smarter. At 9 pm it is turned off: the same.*

- **M-1** The new value reaches the hub through config sync, folded by `EngineConfigApplied` (03a §3.11): replay-safe, applies from that event's `recorded_at`.
- **M-2** Fired, cooking, done and frozen lines never move because of the switch. Hidden bookings keep their fires until the next re-plan or tick of their station; the switch triggers no re-plan by itself and writes no event besides `EngineConfigApplied`.
- **M-3 ON → OFF.** Lines fired by R1 / R2 / R5 stay fired. A booking pushed by a backfill may be planned past its `T` (never past `P − reserve`): today's pass 1 then treats it as a late line and §3.5.6 places it (as after an overrun); FB-1 keeps it within `P`. Parallel siblings stay. No line is planned past `P − reserve` because of the toggle (P-7).
- **M-4 OFF → ON.** Existing bookings become R2 targets from the next pass, each with its own bounds; `why` starts on the next fire.
- **M-5** A promise shown before the change keeps its value.
- **M-6** Turning the switch ON stops shadow mode for that branch (the real engine now does what the shadow computed); OFF with `smart_shadow` on starts it again (§3.14).

**AC-M.1** Random toggles on a rush day → replay equals live at every event (P-6).
**AC-M.2** ON → OFF at t → no line fired before t changes; no group's planned land passes `P − reserve` after t because of the toggle.

### 3.12 R7 — Release gate (owner, OQ-12, OQ-13, OQ-16, OQ-21)

**Story K11.** *The owner will not sell a switch that breaks promises. On an overloaded Friday it must quote no worse than today and promise more honestly; on a busy night the kitchen can carry it must quote shorter waits and cut the longest wait clearly; everywhere it must use idle pans for waiting orders and stop food waiting on the pass.*

On the **same harness** as BEFORE (`priority-before-kit.ts`, seed 2026, the same 36 orders, early / overrun pattern), switch ON, default policies (reserve 1 min; 2 min only by the OQ-21 rule on 5a), Tandoor dine-in Higher, every batch station on **Fire now** (the default, OQ-17 round 4). **No padding change for any gate** (OQ-22). **Honesty gap** = average over orders of `P − real ready` (minutes).

| Scenario | Measure | BEFORE | Gate |
|---|---|---|---|
| **5a** overloaded rush, +3 min overruns | Promises broken | 0 | **0** (OQ-21: if broken > 0 with reserve 1 min, set the reserve to 2 min and re-run; a promise broken with 2 min is a missed gate, never accepted) |
| | Average quote `P − placed` | 42 | **≤ 42** (OQ-16) |
| | Honesty gap | 4.28 | **< 4.28** (OQ-16) |
| | Idle while a **queued** line waited | 23.3 | **< 23.3** (OQ-13) |
| | Food wait (Σ partner waits) | 202 | **≤ 100** |
| | Worst quote, idle while any line waited, late minutes | 81, 200.5, 0 | reported |
| **5b** overloaded rush, +8 min overruns | Promises broken | 3 | **≤ 3** |
| | Average quote | 42 | **≤ 42** |
| | Honesty gap | 3.74 | **< 3.74** |
| | Others | — | reported |
| **5c** a rush the kitchen can carry (OQ-24: the same 36 orders, every arrival time × 2; load over the arrival window **Handi ≈ 84 %, Karahi ≈ 76 %**, BBQ ≈ 30 %, Tandoor oven ≈ 26 %; §12.5) | Promises broken | 0 | **0** |
| | Average quote | 26.1 | **≤ 24.8 (−5 %)** (OQ-22) |
| | Worst quote | 54 | **≤ 43 (−20 %)** (OQ-22) |
| | Food wait | 141 | **< 141** |
| | Idle while a queued line waited | 3.0 | **< 3.0** |
| | Honesty gap, late minutes | 3.39, 0 | reported |
| **S1, S2, S4** | the §12.5 AFTER tables | §12.5 | **equal** (they are exact small cases) |
| **S3 and 5c, extra report rows** (not gates) | the same measures with the Tandoor on **Wait to fill** (N = 3 min, a test value) and on **Full loads only** (N = 3 min, quote and guard per BF-4) | — | reported beside the Fire now row; promises broken must still be 0 (BF-5, P-1) |

plus every property of §10.3 and AC-S.1 / AC-S.2. A missed gate is reported with the numbers; nothing in the rules is loosened to pass (CLAUDE.md).

### 3.13 Pilot readiness (owner, 2026-12-10)

The pilot runs with the switch ON only after **three gates**, in order:

1. **Simulation:** the §3.12 release gates and every §10.3 property test green on the build.
2. **Kitchen QA round on the laptop** (hub + KDS + Pass on one machine, scripted like 03a QA rounds): the fish / karahi together case (S1 shapes), the Tandoor dine-in vs takeaway case (levels, starvation), overruns (FB-1 with padding spent by R2), and a short rush; findings in `docs/reviews/03d-qa1.md`.
3. **Shadow week at the pilot restaurant** (§3.14): the switch stays OFF, `smart_shadow` ON; the kitchen runs on today's engine for a week; each day's comparison report is read by the owner and the lead. Then a platform admin turns the switch ON (OQ-19) and `smart_shadow` off.

### 3.14 Shadow mode (OQ-20; SH-1 – SH-8)

**Story K12.** *Before the restaurant trusts the smart plan, it runs beside the real one for a week. Nobody in the kitchen sees it. Each morning the owner reads: "Yesterday the smart plan would have started 14 dishes sooner, quoted 3 minutes shorter on average, and kept naan off the pass 40 minutes less — and here is every dish where it would have done something different."*

- **SH-1 When.** On a branch with the switch **OFF** and the platform-admin setting `smart_shadow` ON (default off, OQ-23). With the switch ON shadow stops (M-6).
- **SH-2 What it computes.** After every committed write that the engine folds (a submit batch, a tick pass, a Start / Done / void / served), the hub host takes the **real** live state, overrides `config.smart_priority.enabled = true` in a copy of its config (no other change), and asks the pure engine what the smart rules would do **at that instant**: at a submit, the smart `planOrder` for the same proposed order (its would-be `T`, `P` and per-line plan); at a tick pass, the smart `getTickIntents(state', now)` (which lines it would fire now, with `why`). Every decision is made from the real state at that moment: shadow measures the decisions, not a whole alternative evening (a line it would have fired at 12 but the kitchen fired at 19 is compared line by line; what would have followed from the earlier fire is not simulated).
- **SH-3 What it records.** Only per line: `would_fire_at` (the first instant the smart rules would fire it, and `why.rule`), `would_ready_at` (its land in the smart plan at that first fire, else at submit), and per order `would_promise` (the smart `P` at submit). Nothing else.
- **SH-4 Where.** A separate append-only log, **not** the event store and not a projection: one JSON-lines file per business day, `<hub data dir>/shadow/<business_day>.jsonl` (`{ at, kind: 'would_promise' | 'would_fire' | 'would_ready', order_id, order_item_id?, value_ms, rule? }`), written after the commit (`setImmediate`), never inside a writer transaction, never read by the engine, the commands or the screens. Kept 30 days; included in no backup and no sync (it is a trial log). No hub migration.
- **SH-5 No effect.** Shadow writes no event, changes no fire, quote, promise, alert or screen, and adds no statement to any transaction. A throw in shadow is logged (`warn`) and that shadow step is skipped; the real path never sees it. If a shadow step takes longer than 50 ms it is skipped and counted (the 03a §7.1 budgets are for the real path; shadow must not take the tick's time).
- **SH-6 Daily comparison report.** At the business day close (after `BusinessDayClosed`, outside its transaction) the hub writes `<hub data dir>/shadow/<business_day>-report.md` and a CSV, built from the shadow log and the day's real events, per order and summed: real quote vs would-be quote; real fire vs would-fire and real ready (last Done) vs would-ready per line; food wait real (from real Dones) vs would-be (from would-ready); idle unit-minutes beside a waiting queued line, real vs would-be (from would-fire intervals); promises broken real vs would-be; the count of lines by `why.rule`; and the list of lines where the smart plan differed by ≥ 3 min, with its "why" line. A cloud CLI or a USB copy brings the report to the owner and the lead (no owner screen in v1.0; 07 may show it later). The report says plainly that would-be numbers are decisions on the real state, not a replayed evening (SH-2).
- **SH-7 Truth.** Real Start / Done stay the only "what happened"; the report never mixes would-be numbers into real ones (separate columns).
- **SH-8 Same rules.** Shadow uses the same engine code, levels, hold times and policies as the switch ON; a change of any of them applies to shadow from the next step, like the switch (§3.11).

**AC-SH.1** With `smart_shadow` ON and the switch OFF, a rush day's event stream is identical to the same day with shadow OFF (SH-5).
**AC-SH.2** A shadow step that throws leaves the real tick's events and state unchanged and logs one warning.
**AC-SH.3** On S1 with B at +2 run with shadow, the log holds `would_fire` for B at 2 (rule `backfill`) and `would_promise` 25 for B, while the real fire is 39 and the real promise 62.
**AC-SH.4** At day close the report lists B with real ready 59 vs would-ready 22 and sums the day's quotes, food wait and idle in real and would-be columns.

---

## §4. Contracts

### 4.1 Consumes

03a: `EngineState`, `applyEvent`, `planOrder`, `getTickIntents`, `isQueued`, `earliestFit` / `latestFit`, FB-1 / FB-2, STAB-7. 01a: snapshot V4, `branch_engine_settings`, the CLI / `SystemContext` / `config_audit` pattern. 02b `ItemAdded` writer. 03b Pass and KDS.

### 4.2 Exposes

- `@pos/engine`: same API; behaviour switched by `state.config.smart_priority.enabled`. One new pure helper: `slackOf(state, line, t)`. The "why" is computed in the tick and stored on the event. Shadow mode uses the same functions on a config-overridden copy.
- Events: `FireDispatched.why?`, `ItemAdded.hold_ms?`. No new event type, HTTP endpoint, command or error code; one new cloud CLI (`set-kitchen-priority`).

### 4.3 Requirements carried

| To | Requirement |
|---|---|
| Later packaging | Packaging as a paid plugin is decided later; when it is, the switch moves under it without changing the engine contract (`engine_settings.smart_priority`). |
| 07 | RC-5 fields and the shadow report; nothing to build now. |
| Later messaging spec | Telling a takeaway customer by SMS / WhatsApp that the order is ready (CT-6); future, out of scope v1.0. |

### 4.4 Changes to other specs (R26, R34; applied by version bump)

| Row | Spec | Change |
|---|---|---|
| K-1 | **03a v1.2.20 → v1.3.0** | D65 "Smart kitchen priority: 03d"; `ENGINE_STATE_VERSION` 7, `EngineLine.hold_ms`, `config.smart_priority`, `config.station_levels`; pointers in §3.5.1, §3.5.3, §3.6.1 item 2 ("ON: 03d R1–R5"); EF-1 partner test per R3 when ON; §3.11 the new config parts; `ItemAdded.hold_ms?` (03a owns the schema); `FireDispatched.why?` (with `promise_guard`); the batch fire setting (§3.3a: `config.stations[].batch_fire`, Fire now = today, Wait to fill, Full loads only, BF-5); D6 note (ON: §2.4, B-3); the hub host's shadow step (§3.14) beside the `fires` tick, after commit. OFF text unchanged. |
| K-2 | **01a v2.16 → next** | Migration (§5.1); `branch_engine_settings.smart_priority` + the five `smart_*` policy columns (platform-admin only; **not** on the owner wire); `stations.level_*`, `stations.batch_fire_policy`, `stations.batch_fill_wait_ms`, `categories.hold_ms`, `menu_items.hold_ms`; snapshot keys `engine_settings.smart_priority`, `stations[].levels`, `items[].hold_ms`; CLI `set-kitchen-priority`; owner pages `#/stations` levels (W-4) and "When to fire a batch" (BF-8), `#/menu` category presets and item override (H-3, H-4); i18n keys. |
| K-3 | **01c v1.7 → next** | §4.3 `ItemAddedV1.hold_ms: number` (optional; D25 copy). |
| K-4 | **02b v1.0.54 → next** | Copies the snapshot item's `hold_ms` onto `ItemAdded`. |
| K-5 | **03b v1.0.33 → next** | "Why" line on the Pass card and the KDS ticket (Y-1 – Y-4). |
| K-6 | **01b v1.18** | No change: the owner branch settings wire does not carry the switch or the policies (stated in 01b's next bump as a note). |
| K-7 | **Foundation v1.18 → v1.19** (packing note **approved by the owner 2026-12-10**) | §4.7 D36: "With Smart kitchen priority ON (03d R4) same-station siblings cook in parallel; back to back only within the first one's hold time, else `T` moves later." D6 / promise note per the owner's revision of rules 1–2: "With Smart kitchen priority ON a backfill may use a booking's padding down to a reserve (platform-admin setting, default 1 min) and the keep margin; `P` is never broken by a plan (03d §2.4)." |
| K-8 | README | Module map row 03d; migration name at merge. |
| K-9 | **05 v1.0.79 → next** (owner ruling 2026-12-10, §3.10c) | Customer-facing ready time reads **"Ready by {time}"** (the stored `orders.ready_at_ms`, L1) on the token slip and the receipt (QB-16 keeps "never in the past, slip and receipt agree"); no range. The customer display is unchanged (QA7-2 stands; "Token {n} · Ready" is takeaway tier 2, OQ-25). Switch-independent. |
| K-10 | **02b v1.0.54 → next** | Note only: the counter's customer-facing words follow CT-1 ("Ready by"; the cashier reads the cart's "All ready by"); staff clocks (`counterTimeOf`, part rows) unchanged; pickup capture unchanged (§3.2 step 2b). |

---

## §5. Data model and migrations

### 5.1 Cloud — `NNNN_kitchen_priority.sql` (forward-only; number at merge)

```sql
ALTER TABLE branch_engine_settings
  ADD COLUMN smart_priority           BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN smart_shadow             BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN smart_epsilon_ms         INT     NOT NULL DEFAULT 120000 CHECK (smart_epsilon_ms BETWEEN 0 AND 600000),
  ADD COLUMN smart_padding_reserve_ms INT     NOT NULL DEFAULT 60000  CHECK (smart_padding_reserve_ms BETWEEN 0 AND 600000),
  ADD COLUMN smart_keep_spendable     BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN smart_early_pull         BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE stations
  ADD COLUMN level_dine_in  TEXT NOT NULL DEFAULT 'normal' CHECK (level_dine_in  IN ('higher','normal','lower')),
  ADD COLUMN level_takeaway TEXT NOT NULL DEFAULT 'normal' CHECK (level_takeaway IN ('higher','normal','lower')),
  ADD COLUMN level_delivery TEXT NOT NULL DEFAULT 'normal' CHECK (level_delivery IN ('higher','normal','lower')),
  ADD COLUMN level_parking  TEXT NOT NULL DEFAULT 'normal' CHECK (level_parking  IN ('higher','normal','lower')),
  ADD COLUMN batch_fire_policy  TEXT NOT NULL DEFAULT 'fire_now' CHECK (batch_fire_policy IN ('fire_now','wait_to_fill','full_only')),
  ADD COLUMN batch_fill_wait_ms INT  NULL CHECK (batch_fill_wait_ms BETWEEN 60000 AND 1800000 AND batch_fill_wait_ms % 60000 = 0);
ALTER TABLE categories ADD COLUMN hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000);
ALTER TABLE menu_items ADD COLUMN hold_ms INT NULL CHECK (hold_ms BETWEEN 0 AND 3600000);
UPDATE branches SET config_version = config_version + 1;   -- release delivery (0017 pattern)
```

The branch row insert with every default (`issue-registration-code.ts`) passes all checks. Pilot data (Tandoor dine-in Higher, category presets, the pilot Tandoor's station type and "When to fire a batch" choice) is entered through the owner pages or a reviewed setup-data script for the pilot tenant, never inferred from names.

### 5.2 Hub

No migration. `ENGINE_STATE_VERSION` 7; fixtures `engine-log.v7.json` / `engine-state.v7.json`; v6 fixtures stay. Shadow log files under `<hub data dir>/shadow/` (SH-4), not a database.

### 5.3 Upcasters

None: `ItemAdded.hold_ms` (absent = 0) and `FireDispatched.why` are optional.

---

## §6. Endpoints, commands and events

No new HTTP endpoint or command. Existing owner routes gain fields (Zod bodies, existing error codes):

| Route | Owner | New field |
|---|---|---|
| `POST` / `PATCH /v1/admin/branches/:branch_id/stations[/:station_id]` (01a §6.9) | 01a | `levels: { dine_in?, takeaway?, delivery?, parking? }`; `batch_fire: { policy: 'fire_now' \| 'wait_to_fill' \| 'full_only', wait_ms?: number }` (batch stations) |
| `POST` / `PATCH /v1/admin/categories` (01a §6.13) | 01a | `hold_ms: number \| null` |
| `POST /v1/admin/menu-items`, `PATCH …/:item_id` (01a §6.14, §6.15) | 01a | `hold_ms: number \| null` |

**Cloud CLI `set-kitchen-priority`** (platform admin; `apps/cloud/src/cli/`, `SystemContext`): `--branch <id>` and any of `--on | --off`, `--shadow on|off`, `--epsilon-min <n>`, `--padding-reserve-min <n>`, `--keep-spendable on|off`, `--early-pull on|off`; validates the ranges of §3.1a; one `config_audit` row (actor `cli`, before / after) and one bump of that branch per changing run; an unchanged run writes nothing (S26).

Events: `FireDispatched.why?`, `ItemAdded.hold_ms?`; `EngineConfigApplied` carries the new config parts. 03d stays a separate spec despite the README size budget (owner, OQ-14).

---

## §7. Cross-cutting

- **7.1 Performance.** 03a §7.1 budgets stand (p99 ≤ 50 ms per submit). R2's search is bounded per free unit by the bookings its interval overlaps on that station; R5 by one station's candidates. Measured only by `pnpm test:perf` on the owner's machine / pilot hardware; no timing assert in the normal gate (AD-32). Shadow (§3.14) runs after commit, skips any step over 50 ms (SH-5), and is measured in the same `test:perf` run with `smart_shadow` on.
- **7.2 Logging.** Backfill, early pull and level decisions log at `debug` with `order_item_id`, `why.rule`, `slack_ms` (no PII).
- **7.3 Folder placement.** `packages/engine/src/priority/` (smart rules); the switch read in `tick.ts` / `plan.ts` / `queued.ts`; tests beside the BEFORE files; shadow in `apps/hub/src/engine-host/shadow/` (step, log writer, day-close report); CLI `apps/cloud/src/cli/set-kitchen-priority.ts`.

## §8. Client contract

Owner app: W-4 and BF-8 (`#/stations`), H-3 / H-4 (`#/menu`), always shown. Hub Pass and KDS: Y-1. Strings `owner.kitchenPriority.*`, `pass.why.*`, `kds.why.*`, English and Urdu. No owner page shows the switch or a policy.

## §9. Error catalogue additions

None (validation reuses `400 VALIDATION_FAILED`). CLI range errors are messages, as `set-branch-settings`.

---

## §10. Tests

### 10.1 OFF is today (every 03d commit)

1. Every existing 03a engine and hub test, unchanged.
2. `priority-before.test.ts` unchanged.
3. AC-S.2: the key absent vs `enabled: false` → identical event stream.

### 10.2 Before / after scenarios (`packages/engine/test/priority-after.test.ts`, same driver)

Expected AFTER values are the hand calculation of §12.5 (S1, S2, S4) and the rule-derived outcomes below; a test that disagrees is investigated, not edited to pass. **Scenario 5c is added to the BEFORE file first** (`fridayRush(2026, 3 * M, stretch 2)`: the same generator with every arrival time × 2), asserting the §12.5 BEFORE numbers.

| Scenario | AFTER assertion |
|---|---|
| S1 | AC-2.2, AC-1.4, AC-1.5; §12.5 table |
| S2 | AC-2.3; §12.5 table |
| S3a, 3b, 3d | Fire order as BEFORE |
| S3c | AC-5.1 |
| S3e | Fire now (default): a part load may backfill (B-6); D's naan never past `P_D − 1`. Extra report rows: Wait to fill (N = 3) and Full loads only |
| New S3f / S3g | AC-5.2 / AC-5.3 |
| New S3h | AC-BF.2 – AC-BF.4 (switch OFF and ON) |
| S4a / S4b | AC-3.1 / AC-3.2 / AC-1.3; §12.5 table |
| New S6 (O06 shape) | AC-4.1, AC-4.2 |
| S5a, S5b, S5c | §3.12 gate table; full order tables to `PRIORITY_SIM_OUT` |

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
- **P-10 Early pull within hold:** every `early_pull` fire's dish waits ≤ its hold (planned), and each pull let another line start earlier (E-2).
- **P-11 Shadow has no effect:** with `smart_shadow` on and the switch off, the event stream equals the same day with shadow off (AC-SH.1).
- **P-12 Pickup not cooked early (CT-3):** no line of a takeaway with `pickup_at_ms` fires before its planned fire for the pickup.
- **P-13 Fire now is today:** with every batch station on Fire now, switch OFF, the event stream equals 03a v1.2.20's; under Wait to fill / Full loads only no load passes `P − reserve` except by a disturbance, and every part-load fire under Full loads only has `why.rule = 'promise_guard'`.

### 10.4 Hub, cloud, client

Cloud: migration, routes, S26 no-op writes, snapshot keys (levels branch bump, hold times tenant bump); the owner settings wire neither returns nor accepts `smart_*`; CLI `set-kitchen-priority` (ranges, audit, bump, no-op). Hub: `EngineConfigApplied` with the switch, policies and levels; `why` stored and replayed; Pass and KDS lines; shadow step, log file, a throwing step, the day-close report (AC-SH.1 – AC-SH.4). Client: levels and hold-time fields always shown; no switch or policy on owner pages; English and Urdu. E2E: one Pass card and one KDS ticket with a "why" line on a seeded ON branch.

Customer-facing (§3.10c, K-9): AC-CT.1 ("Ready by" on slip and receipt, English and Urdu) in the 05 receipt tests; AC-CT.4 the 05 display tests unchanged; AC-CT.2 and AC-CT.3 in the engine scenarios. Batch fire (§3.3a): cloud — `batch_fire_policy` / `batch_fill_wait_ms` checks, snapshot omission at default, one bump; client — the `#/stations` section on batch stations only.

---

## §11. Build order (for the plan)

0. **Measure and prototype first** (owner, 2026-12-10): add 5c to the BEFORE tests; then R1–R5 behind the switch in the engine only, run on S1, S2, S4, 5a, 5b, 5c; numbers to the owner. If 5a breaks a promise with reserve 1 min, re-run with 2 min (OQ-21). The rest of the build starts after the owner has the prototype's numbers. The prototype also runs S3 and 5c with Wait to fill and Full loads only for the report rows (§3.12).
1. Data: migration, CLI, wire schemas, snapshot keys, 02b copy. 2. Engine state v7, the switch read, OFF proofs; batch fire setting (§3.3a, BF-1 – BF-9; Fire now proofs P-13). 3. R3 + R4. 4. R2 at placement, then at the tick. 5. R1 early pull + R5 + levels. 6. `why` + Pass / KDS line; customer-facing "Ready by" (§3.10c, K-9). 7. Shadow mode and its report. 8. AFTER scenarios, properties, gate run, report. Then pilot gates 2 and 3 (§3.13).

---

## §12. Definition of Done, answered questions, open questions, reachability

### 12.1 Definition of Done

§10.1 green on every commit; all §3 ACs and §10.3 properties green; §3.12 gates met and reported; §3.10c ACs green; normal gate and CI green; pilot gates 2 and 3 passed before a platform admin turns the switch on for the pilot.

### 12.2 Checklist

- [ ] OFF identical · [ ] R1–R6 ACs · [ ] S-, PL-, W-, BF-, H-, RC-, Y-, QP-, CT-, M-, SH- ACs · [ ] P-1 – P-13 · [ ] gate table (5a, 5b, 5c, S1, S2, S4) · [ ] K-1 – K-10 applied by version bump · [ ] pilot gates 1–3

### 12.3 Answered (owner, 2026-12-10)

| # | Answer | Applied in |
|---|---|---|
| OQ-1 | **(round 2, replaces round 1)** No plugin / entitlement system for now: a per-branch setting only a platform admin turns on; ε, padding reserve, keep-margin use and early pull are platform-admin per-branch settings with defaults; owner-facing settings are hold time and station levels only. Packaging as a paid plugin is decided later. | §3.1, §3.1a |
| OQ-2 | A backfill may spend the keep margin | B-3 |
| OQ-3 | Hold time and `max_early_ms` both stay in v1.0; revisit after the pilot | P-2, H-1 |
| OQ-4 | A scheduled line may be pulled early if it then waits ≤ its own hold | R1 E-2 |
| OQ-5 | ε = 2 min, a platform-admin setting | §3.1a |
| OQ-6 | Slack includes the cooking partner's hold | §3.0 `σ` |
| OQ-7 | Back to back within the first dish's hold, else `T` later | R4 |
| OQ-8 | Higher / Normal / Lower; default Normal; pilot Tandoor dine-in Higher in its data | §3.7 |
| OQ-9 | Waada Guard only | §3.0, §3.10 |
| OQ-10 | Item → category preset → 0 (never pushed); pilot categories pre-filled | §3.8 |
| OQ-11 | "Why" on KDS too | §3.10a |
| OQ-12 | 5b: broken promises ≤ BEFORE; (round 2) plus average quote ≤ BEFORE and a smaller honesty gap | §3.12 |
| OQ-13 | Gate on queued-only idle; the broad measure reported | §3.12 |
| OQ-14 | 03d stays separate | §6 |
| OQ-15 | Confirmed with the revision of rules 1–2 | B-2 |
| OQ-16 | Overloaded rush (5a / 5b): average quote ≤ BEFORE and honesty gap shrinks; S1 / S2 targets as calculated; new scenario 5c at ~85 % load: quote −20 %, 0 broken, food wait and queued idle below BEFORE; 5c's BEFORE measured first | §3.12, §12.5 |
| OQ-18 | Early pull may use a pan already idle and works at placement too, within the line's hold | R1 E-2, E-3 |
| OQ-19 | Off by default; turned on after the shadow week | S-1, §3.13 |
| OQ-20 | Shadow mode: with the setting off, compute the smart plan for the same orders, record only would-fire / would-ready per line in a separate log, no effect; a daily comparison report | §3.14 |
| OQ-21 | Never accept a broken promise: if 5a breaks one, raise the padding reserve to 2 min and re-run | §3.1a, §3.12, §11 |
| OQ-22 | (c) both: on 5c the average quote drops ≥ 5 % (≤ 24.8) **and** the worst quote ≥ 20 % (≤ 43), with 0 broken promises and food wait / queued idle below BEFORE; no padding change for the gate | §3.12 |
| OQ-23 | Shadow mode is a platform-admin per-branch setting, off by default, turned on for the pilot's shadow week | §3.1a, §3.14 |
| OQ-24 | 5c = doubled arrivals (Handi ≈ 84 %, Karahi ≈ 76 %), stated in the gate table | §3.12 |
| — | S4b's later ready (inside the promise, food stays hot) is an intended trade-off | AC-3.2, §12.5 |
| — | "What the customer is told": one "Ready by {time}" (the latest), never a range; `P` the hard cap for every order type; a stated pickup is timed to the pickup; "Token {n} · Ready" on the customer display (deferred to takeaway tier 2 in round 4, OQ-25); SMS / WhatsApp later | §3.10c |
| OQ-17 | (round 4) Batch stations keep the batch model; a per-station owner setting "When to fire a batch": Fire now (default, today) · Wait to fill up to N min · Full loads only; honest quotes per policy, the promise above every policy, never silently overridden; gates on Fire now, Wait / Full only reported on S3 and 5c; the slot model stays an alternative by station type | §3.3 B-6, §3.3a, §3.12 |
| OQ-25 | (round 4) Deferred: the customer display stays as today in v1.0; "Token {n} · Ready" moves to takeaway tier 2; "Ready by {time}" stays on the cashier, slip and receipt | §3.10c CT-4, K-9 |
| OQ-26 | (a) Full loads only: the owner also sets N (max wait), used only to quote and to trigger the promise guard; fires only when full or by the guard · (b) works with the switch on or off · (c) Waada Guard batch stations only in v1.0; EDF / FIFO keep today's firing | §3.3a |
| — | Foundation v1.19 packing note approved | K-7 |

### 12.4 Open questions for the owner

| # | Question | Why |
|---|---|---|
| — | None. Every owner question is answered (§12.3); the spec is complete for step 0 and the build. | |

### 12.5 Measured BEFORE of 5c, and reachability of every gate (2026-12-10)

Method: the final rules (rounds 1–3) applied by hand to S1, S2, S4 (cook times, capacities, arrivals and policies as the BEFORE harness: padding 3, keep 1, freeze 2, reserve 1, fish hold 5, karahi hold 8); measures as BEFORE report §1; **honesty gap** = average `P − real ready`. 5c's BEFORE was **measured** with the existing harness (03a v1.2.20, `priority-before-kit.ts`, `fridayRush` with every arrival time × 2, run in a scratch copy on 2026-12-10; the probe is not committed: build step 0 adds it to `priority-before.test.ts`). Capacity bounds come from a small list-scheduling script over the BEFORE order tables (scratch). **The S1 / S2 / S4 AFTER numbers are calculations, not measurements;** build step 0 measures them.

**S1 — one Karahi slot** (A: fish 0 → 40, karahi booked 19 → 39, `T` 40, `P` 43; B karahi 20). Changed from round 1 by OQ-18 (early pull on an idle pan, at placement):

| B at | How | B fires → done (`P_B`) | A karahi | Broken | Avg / worst quote | Honesty gap | Idle K | … while a line waited | … a queued line | Food wait |
|---|---|---|---|---|---|---|---|---|---|---|
| +2 | backfill | **2 → 22** (25) | 22 → 42 (fish waits 2 ≤ 5; 42 = `P_A − 1`) | 0 | **33** / 43 (51.5 / 60) | **2** (3) | **2** (19) | **2** (19) | 0 (17) | 2 (1) |
| +10 | early pull at placement | **32 → 52** (55) | **12 → 32** (waits 8 = hold) | 0 | **44** / 45 (47.5 / 52) | 3 (3) | **12** (19) | **12** (19) | **2** (9) | 8 (1) |
| +15 | early pull at placement | **35 → 55** (58) | **15 → 35** (waits 5) | 0 | **43** / 43 (45 / 47) | 3 (3) | **15** (19) | **15** (19) | **0** (4) | 5 (1) |
| +17 | early pull at the tick (A frozen at placement, E-3) | **37 → 57** (62, set at placement) | **17 → 37** (waits 3) | 0 | 44 / 45 (=) | **4** (3) | **17** (19) | **17** (19) | **0** (2) | 3 (1) |
| +19 | — | 39 → 59 (62) | 19 → 39 | 0 | 43 / 43 (=) | 3 (=) | 19 | 19 | 0 | 1 |

(BEFORE in brackets.) The early pull trades food wait within the karahi's hold (up to 8 min) for B's shorter wait; at +17 B is ready 2 min sooner than its promise said, so the honesty gap grows there.

**S2 — two Karahi slots, Z busy to +20**

| B at | B fires → done | A karahi | Broken | Avg / worst quote | Honesty gap | Idle K | … while a line waited | … a queued line | Food wait |
|---|---|---|---|---|---|---|---|---|---|
| +2 | **2 → 22** | 20 → 40 (keep spent) | 0 | **33** / 43 (42) | 3 (3) | 20 (=) | **2** (19) | **0** (17) | **0** (1) |
| +10 | **10 → 30** | 20 → 40 | 0 | **33** / 43 (38) | 3 | 20 | **10** (19) | **0** (9) | **0** (1) |
| +15 | **15 → 35** | 20 → 40 | 0 | **33** / 43 (35.5) | 3 | 20 | **15** (19) | **0** (4) | **0** (1) |
| +17 | 20 → 40 | 19 → 39 (frozen) | 0 | 34.5 / 43 (=) | 3 | 20 | 19 | 2 | 1 |
| +19 | 20 → 40 | 19 → 39 (frozen) | 0 | 33.5 / 43 (=) | 3 | 20 | 19 | 0 | 1 |

**S4 — one Karahi slot; X 0 → 20; S fish 30 + karahi 20 at +1; Q karahi at +2**

| Case | S fish | S karahi | S ready | Q | Broken | Avg / worst quote | Honesty gap | Idle | Food wait |
|---|---|---|---|---|---|---|---|---|---|
| 4a X on time | **10 → 40** (1 → 31) | 20 → 40 | 40 (=) | 40 → 60 | 0 | 42 / 61 (=) | 3 (=) | 0 | **0** (9) |
| 4b X done 15 | **10 → 40** (1 → 31) | 15 → 35 (early pull, waits 5 ≤ 8) | **40** (35) | 35 → 55 (=) | 0 | 42 / 61 (=) | **6.3** (8) | 0 | 5 (4) |

In 4b the smart plan is ready 5 min **later** for S than today (still 3 min inside its promise) because R3 no longer fires the fish early; food wait is 5 instead of 4. This is the cost of R3 when a station frees earlier than planned: **an intended trade-off, accepted by the owner** (round 3).

**5c BEFORE (measured, 03a v1.2.20):** the same 36 orders (seed 2026, same mix, same cook times, every 6th slot line 3 min early, every 8th +3 min), arrivals at twice the times (≈ 4 → 187 min). Load over the arrival window: Handi ≈ 84 %, Karahi ≈ 76 %, BBQ ≈ 30 %, Tandoor oven ≈ 26 % if every load were full (OQ-24: accepted as 5c).

| Orders | Broken | Avg / worst late | Avg / worst quote | Honesty gap | Idle (studied) | Idle while a line waited | … a queued line | Food wait |
|---|---|---|---|---|---|---|---|---|
| 36 | 0 | 0 / 0 | **26.1** / 54 | 3.39 | 1022 | 161 | **3.0** (Tandoor 3.0) | **141** |

(Also measured for reference: arrivals × 1.8: quote 27.6, food wait 148.5, queued idle 7.8; × 2.2: 25.3, 141.3, 5.5. 5a / 5b honesty gaps: 4.28 / 3.74.)

**Reachability:**

| Gate | Expectation | Basis |
|---|---|---|
| 5a broken = 0 | **At risk**; reserve 2 min is the fallback (OQ-21) | Backfills leave some groups 1 min of padding; every 8th line overruns 3 min. Measured in step 0. |
| 5a / 5b average quote ≤ 42 | **Reachable** | Placement can only find earlier or equal `T` except where R4 must advance `T` (L-3); the ideal kitchen bound is ≈ 36–38 + 3. |
| 5a / 5b honesty gap shrinks (4.28 / 3.74) | **Plausible, not certain** | R3 stops early fires that made orders ready well before `P` (O23, O25, O31, O33, O36: 7.5–8.5 min early); but early pulls at the tick after a promise was set (S1 +17) widen it. |
| 5a queued idle < 23.3 | **Plausible** | BBQ 5, Handi 5, Tandoor 13.3 BEFORE; R2 / E-2 let queued lines into those gaps; the Tandoor part is measured on Fire now (the default). |
| 5a food wait ≤ 100 | **Plausible, tight** (estimate 80–110) | The five largest BEFORE waits (O21 38, O13 29, O35 18.5, O31 18, O06 17) come from EF-1 early fires (R3 removes them) and D36 packing (R4 caps O06 at 8); R2 and the early pull add back up to each dish's hold. |
| 5b broken ≤ 3 | Probably met | |
| **5c average quote ≤ 24.8 (−5 %)** | **Reachable but tight** | Quote = `T − placed` + 3 padding; `T − placed` ≥ each order's own longest dish, average **18.5** on these orders, so even an empty kitchen quotes **21.5**. At 5c's load an ideal kitchen's average real wait is **21.4** (arrival order; 21.4 smallest order first, 22.0 longest line first, 21.5 shortest line first), so the smart plan's average quote cannot go below ≈ **24.4**: the gate leaves ≈ 0.4 min. Expected from R2 / E-2 (S1, S2: −9 to −18 min on the orders that backfill) and R4; a miss is reported with the numbers. |
| **5c worst quote ≤ 43 (−20 %)** | **Reachable in principle** | BEFORE 54; the ideal kitchen's worst wait is 39, + 3 padding = 42. The worst BEFORE quotes come from long Handi queues where R2 / early pull can fill idle gaps; R4 may move a `T` later (L-3), which can raise a worst quote. |
| 5c broken 0 | Probably met | 5c has more padding room than 5a. |
| 5c food wait < 141 | **Plausible** | Same sources as 5a. |
| 5c queued idle < 3.0 | **Plausible, small margin** | 3.0 min, all on the Tandoor; Fire now lets a part load take an idle oven. |
| S1 / S2 / S4 | Equal to the tables above | Exact small cases. |

# Order changes, line B: status

Lead: the inventory lead. Builder FIXER 08e, tester QA 08e, inventory server. Plan, files and the talk between the leads: `20-order-changes-plan.md`. Way of working: `08e-loop.md`; who builds after QA CLEAN and the lead's merge as there.

**State: B1 BUILDING** (2027-01-02), branch `claude/20b-1-late-times`.

| Step | What | Spec | State |
|---|---|---|---|
| B1 | Late times as settings, and the one mechanism for settings | 23 | building |
| B2 | Take back a wrong hand-over | 24 v0.1 | in its hostile review, pictures being drawn |
| B3 | Cooked and ready | 22 v0.5 READY, ours since 2027-01-02 | after B2 |
| End | Both lines together | 20 to 24 | after B3 and A2 |

## B1, rulings (spec 23 is v0.2 READY since 2027-01-02; where a ruling and v0.2 differ, v0.2 wins)

1. **Nothing set = today.** First test, before any change: the snapshot of the demo restaurant byte for byte, the golden day and the kitchen round's tests untouched through the whole step.
2. **The old door stays safe.** An owner page still open from before the update can send `dish_late_pct`: the route takes it and writes the branch's `late.orange_pct` row (125 deletes the row), the same audit row. Never two values for one branch.
3. **The hub resolves, the screens show** (23 §3, E-11a): `LineDetail.late`, absent = all defaults; line to item in the hub's memory; `round-late.ts` stays at 0 statements. Kitchen screen, Pass, tile, sheet and alert say the same number for a dish with its own limits.
4. **Alert off** as 23 E-10: no `line_cooking_long` for the dish; "Running late" of an order stays as it is.
5. **"Press Start" off** as 23 E-10: after the dish's own time it is orange with "Press Start", as today.
6. Only the card "Late times" is built. No key and no empty card for 21 or 22: line A and B3 add theirs.
7. Migration: the next free cloud number at the merge. No hub migration, no event, no error code.
8. An engine change is not expected. If one is needed, stop and say so first.

## B1, tasks

One task, one commit with its spec section, failing test first.

| # | Task | Proof |
|---|---|---|
| 0 | the "nothing set" proof (ruling 1) | green before and after every task |
| 1 | `packages/domain/src/rules.ts`: the six `late.*` keys with schema, default and levels; `resolveRule`; the source test that forbids other readers | all seven steps and every gap |
| 2 | `dish-late.ts` takes the rule (E-10, E-11), `DISH_LATE` and `STANDS_ORANGE_MIN` go | every limit at its exact minute; off |
| 3 | optional `order_rules` in the snapshot, read key by key on the hub; `features=order_rules` (E-7); the base from the old key (E-12) | broken value, unknown key, old hub with new cloud, new hub with an old snapshot at 140 |
| 4 | cloud: table `order_rules`, `GET` / `PUT /v1/admin/rules`, audit, builder, move of `dish_late_pct` (E-12) | 125 no row, 140 keeps 140; `CONFIG_STALE`; another tenant's ids; statements with 300 dishes |
| 5 | kitchen screen, Pass, waiter, tile, alerts use it; `NOT_STARTED_AFTER_MS` goes (E-11); a new limit reaches the open screens and alerts (E-13) | one number everywhere for a dish with its own limits; a limit raised, lowered, switched off with open alerts |
| 5a | a new, restored or joined size takes what its brothers share (E-4) | agree and differ |
| 6 | owner page "Rules" with the card "Late times", the link from Kitchen timing; nothing in the dish's or category's form (23 §2); English and Urdu | pictures at 1280, 800 and 390 |
| 7 | browser file `20b-late-times.spec.ts` | read, change, own for a dish, back to usual |

Pictures of task 6 go to `docs/design/20-order-changes/b1/`; the lead looks at them, the owner has said to go on without his OK.

## After B, seen and left

(nothing yet)

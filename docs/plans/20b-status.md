# Order changes, line B: status

Lead: the inventory lead. Builder FIXER 08e, tester QA 08e, inventory server. Plan, files and the talk between the leads: `20-order-changes-plan.md`. Way of working: `08e-loop.md`; who builds after QA CLEAN and the lead's merge as there.

**State: B1 BUILDING** (2027-01-02), branch `claude/20b-1-late-times`.

| Step | What | Spec | State |
|---|---|---|---|
| B1 | Late times as settings, and the one mechanism for settings | 23 | building |
| B2 | Take back a wrong hand-over | 24 | spec rows being written |
| B3 | Cooked and ready | 22 | waits for "SPEC 22 READY" |
| End | Both lines together | 20 to 24 | after B3 and A2 |

## B1, rulings (they stand beside spec 23 until v0.2 has them)

1. **Nothing set = today.** First test, before any change: the snapshot of the demo restaurant byte for byte, the golden day and the kitchen round's tests untouched through the whole step.
2. **The old door stays safe.** An owner page still open from before the update can send `dish_late_pct`: the route takes it and writes the branch's `late.orange_pct` row (125 deletes the row), the same audit row. Never two values for one branch.
3. **The hub resolves, the screens show.** A line's six values go out with the line (kitchen, Pass, waiter's facts) already resolved, or every screen calls the same `resolveRule` with the config it has: the builder picks the one with fewer places, and writes which. Kitchen screen, Pass, tile, sheet and alert must say the same number for a dish with its own limits.
4. **Alert off** means no "Running late" for that dish by its own time. An order's passed promise (03a slip) still warns as today: that is the order's plan, not the dish's time.
5. **"Press Start" off** means no orange and no words for a missing Start; the dish is late by its time as any other.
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
| 3 | optional `order_rules` in the snapshot, read key by key on the hub (E-7) | broken value, unknown key, old hub |
| 4 | cloud: table `order_rules`, `GET` / `PUT /v1/admin/rules`, audit, builder, move of `dish_late_pct` (E-12) | 125 no row, 140 keeps 140; `CONFIG_STALE`; another tenant's ids; statements with 300 dishes |
| 5 | kitchen screen, Pass, waiter, tile, alerts use it | one number everywhere for a dish with its own limits |
| 6 | owner page "Rules" with the card "Late times", the link from Kitchen timing, the line on the dish's and category's form; English and Urdu | pictures at 1280, 800 and 390 |
| 7 | browser file `20b-late-times.spec.ts` | read, change, own for a dish, back to usual |

Pictures of task 6 go to `docs/design/20-order-changes/b1/`; the lead looks at them, the owner has said to go on without his OK.

## After B, seen and left

(nothing yet)

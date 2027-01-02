# Kitchen round: the causes (2027-01-01)

Found by the fixer on `main` 364c2e8ea. Nothing was repaired and nothing in `packages/engine` changed. The owner decides.
The scripts are in `docs/reviews/kitchen-round-causes/`.

## a) Done pressed late: the next dish comes at its old time, the place is still taken

**Cause.** The engine plans the next dish for the minute in which the place is due to be free. At that minute it sends it by the clock alone and does not look whether the place is free.

- `packages/engine/src/tick.ts:154` (`scheduledFires`): a dish goes as soon as its planned time has come. There is no check of free places. (The early fill has one.)
- `tick.ts:528` (`cascadeAt`): a dish counts as late only when the time is *past* its planned end. The next dish is planned for exactly that end, and the sending comes first in the same pass. So the shift for a late dish always comes too late for the first dish behind it.
- `tick.ts:559` (`pushDown`): dishes further back are moved by a late dish, but never past the time promised to the guest (03a v1.2.20 FB-1, owner 10 Dec 2026).

**Shown by** `causes.mts` a: 1 place, 10 minutes a dish, no Done. Next dish planned 10.0 min, shown 10.0 min, the first still cooking. QA's own log says the same, 6 of 6.

**What it means.** The cook sees one dish more than there are places. Nothing is lost and no amount is wrong.

**To decide.** Either it stays (the cook sees at once what is next), or a dish waits until a place is free. Waiting has a price: when a cook forgets Done, the dishes behind it do not show until somebody taps, and they may pass their promised time. FB-1 was made against that.

## b) Batch Tandoor empty while a lone bread waits

**Cause.** One load may hold two kinds of bread: bread that waits for nobody, and bread timed to another dish of its order (a boti, a tikka, a karahi). The engine sends a load early only when *every* bread in it waits for nobody. One timed bread holds back the whole load.

- `tick.ts:422` (`fillLoad`): `if (!load.order_item_ids.every((id) => … isQueued(…))) continue;`

**Shown by** `causes.mts` b: the same lone bread, the oven free at 5.0 min. Alone in its load it is shown at 5.0 min. In one load with a bread timed to a boti it is shown at 11.0 min.

**QA's rush, played again in the engine** (`rush-gaps.mts`): all 5 empty stretches have such a mixed load.

| Empty | The load held back | Waiting for nobody | Would the lone bread alone have fitted before the next load? |
|---|---|---|---|
| 4.3 min | 18 garlic naan, 4 min | 6 | yes |
| 2.2 min | 21 roti, 2 min | 16 | yes |
| 0.8 min | 11 roti, 2 min | 4 | no |
| 0.6 min | 16 roghni naan, 4 min | 9 | no |
| 0.5 min | 23 roti, 2 min | 20 | no |

So QA's guess (the next planned load is protected) is right for the last three. The 4.3 and the 2.2 minutes come from the mixed load. The last column is the cook time against the length of the gap, not a run of a changed engine.

**To decide.** Either it stays, or the breads that wait for nobody go early on their own when they fit before the next load. The timed breads keep their time. This makes one load more now and then, so more work at the oven.

## c) Tandoor "slot": the taps for one big order

Counted on the kitchen screen in a browser, 1920 x 1080, 40 places, bread pressed Done after its cook time (`slot-taps.spec.ts.txt`, to be copied to `apps/client/e2e/`):

| One order of | Start | Done | Together |
|---|---|---|---|
| 30 | 1 | 1 | 2 |
| 90 | 3 | 3 | 6 |

The screen already shows the breads of one order as one row ("40 ×") with one button. 90 breads need three rounds because there are 40 places: 40, 40, 10. QA's "90 Done" are the messages to the hub, one for each bread; the cook taps once. A Done before half of the cook time asks "Done already? Tap again", which is one tap more each time. Breads of several orders are several rows, each with its own two taps.

**One button for the whole row (described only, not built).** With 90 breads and 40 places, the row would stand as one: "90 ×, 40 in, 50 to go". One tap on Start puts in what fits. One tap on "Done, next in" takes the 40 out and starts the next 40. That is 4 taps and not 6: Start, twice "Done, next in", Done. Two taps for 90 would mean that the breads after the first 40 start by themselves, and then the screen says "cooking" for bread that is not in the oven. I advise against that.
